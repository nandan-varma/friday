import {
  createAgentUIStreamResponse,
  generateId,
  safeValidateUIMessages,
  type UIMessage,
} from "ai";
import { z } from "zod";
import { chatAgent } from "@/agents/chat-agent";
import { holdDbClient, withRequestDb } from "@/db";
import { getAuthenticatedUserId, parseJsonBody } from "@/lib/api";
import { readChat, saveChat } from "@/lib/chat-store";
import { startChatStream } from "@/lib/chat-stream";
import { createLogger } from "@/lib/logger";
import { chatRatelimit } from "@/lib/ratelimit";

export const maxDuration = 30;

const log = createLogger("api/chat");
const chatRequestSchema = z.object({
  id: z.string().uuid(),
  message: z.unknown(),
});

async function handlePost(req: Request) {
  const startedAt = Date.now();
  const userId = await getAuthenticatedUserId();
  if (!userId) {
    log.warn("unauthorized request");
    return new Response("Unauthorized", { status: 401 });
  }

  // Rate limiting is a safety net, not core functionality - if the binding
  // check fails, let the request through rather than 500ing chat entirely.
  try {
    const { success } = await chatRatelimit.limit(userId);
    if (!success) {
      log.warn("rate limited", { userId });
      return new Response("Too many requests", { status: 429 });
    }
    log.debug("rate limit ok", { userId });
  } catch (error) {
    log.error("rate limit check failed, allowing request", { userId, error });
  }

  const parsed = await parseJsonBody(req, chatRequestSchema);
  if (parsed.error) return parsed.error;
  const { id, message } = parsed.data;
  const validatedIncomingMessage = await safeValidateUIMessages({
    messages: [message],
  });
  if (!validatedIncomingMessage.success) {
    return Response.json({ error: "Invalid chat message" }, { status: 400 });
  }
  const [incomingMessage] = validatedIncomingMessage.data;
  if (!incomingMessage) {
    return Response.json(
      { error: "Chat message is required" },
      { status: 400 },
    );
  }
  log.info("chat request", {
    userId,
    chatId: id,
    messageId: incomingMessage.id,
  });

  const existing = await readChat(id, userId);
  // `safeValidateUIMessages` rejects an empty `messages` array, but a brand
  // new chat has no history yet - skip validation rather than treating
  // "no chat row exists" as corrupted persisted state.
  const existingMessages = existing?.messages;
  const validatedExistingMessages =
    Array.isArray(existingMessages) && existingMessages.length > 0
      ? await safeValidateUIMessages({ messages: existingMessages })
      : { success: true as const, data: [] as UIMessage[] };
  if (!validatedExistingMessages.success) {
    log.warn("invalid persisted chat history", { userId, chatId: id });
    return Response.json(
      { error: "Chat history could not be read" },
      { status: 409 },
    );
  }
  const messages = [...validatedExistingMessages.data, incomingMessage];

  await saveChat({ id, userId, messages, activeStreamId: null });

  // Keep the request's pg client open until both stream callbacks have
  // finished writing (onFinish + consumeSseStream run after this handler
  // returns its streaming Response).
  let resolveLifetime: () => void = () => {};
  const lifetime = new Promise<void>((resolve) => {
    resolveLifetime = resolve;
  });
  holdDbClient(lifetime);
  let lifetimeResolved = false;
  const finishLifetime = () => {
    if (lifetimeResolved) return;
    lifetimeResolved = true;
    resolveLifetime();
  };
  let pendingCallbacks = 2;
  const callbackDone = () => {
    pendingCallbacks -= 1;
    if (pendingCallbacks === 0) finishLifetime();
  };

  try {
    return await createAgentUIStreamResponse({
      agent: chatAgent,
      uiMessages: messages,
      options: { userId },
      generateMessageId: generateId,
      onFinish: async ({ messages: finalMessages }) => {
        try {
          log.info("agent finished", {
            userId,
            chatId: id,
            durationMs: Date.now() - startedAt,
          });
          await saveChat({
            id,
            userId,
            messages: finalMessages,
            activeStreamId: null,
          });
        } finally {
          callbackDone();
        }
      },
      async consumeSseStream({ stream }) {
        try {
          const streamId = generateId();
          log.debug("creating resumable stream", {
            userId,
            chatId: id,
            streamId,
          });
          // Start pumping the tee'd SSE stream into the chat's Durable Object
          // immediately, then record the active stream id so a reconnecting
          // client can find it.
          const pump = startChatStream(id, streamId, stream);
          await saveChat({ id, userId, messages, activeStreamId: streamId });
          await pump;
        } finally {
          callbackDone();
        }
      },
    });
  } catch (error) {
    finishLifetime();
    throw error;
  }
}

export const POST = withRequestDb(handlePost);
