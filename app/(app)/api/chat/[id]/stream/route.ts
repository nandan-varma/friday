import { UI_MESSAGE_STREAM_HEADERS } from "ai";
import { withRequestDb } from "@/db";
import { getAuthenticatedUserId } from "@/lib/api";
import { readChat } from "@/lib/chat-store";
import { resumeChatStream } from "@/lib/chat-stream";
import { createLogger } from "@/lib/logger";

const log = createLogger("api/chat/stream");

async function handleGet(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await getAuthenticatedUserId();
  if (!userId) {
    log.warn("unauthorized resume attempt");
    return new Response("Unauthorized", { status: 401 });
  }

  const { id } = await params;
  const chatRow = await readChat(id, userId);

  if (!chatRow?.activeStreamId) {
    log.debug("no active stream to resume", {
      chatId: id,
      userId,
    });
    return new Response(null, { status: 204 });
  }

  log.info("resuming stream", {
    chatId: id,
    streamId: chatRow.activeStreamId,
    userId,
  });
  const body = await resumeChatStream(id, chatRow.activeStreamId);
  if (!body) {
    log.debug("stream not available in ChatStream", {
      chatId: id,
      streamId: chatRow.activeStreamId,
    });
    return new Response(null, { status: 204 });
  }
  return new Response(body, {
    headers: UI_MESSAGE_STREAM_HEADERS,
  });
}

export const GET = withRequestDb(handleGet);
