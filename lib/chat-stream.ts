import { env } from "cloudflare:workers";

function getChatStreamStub(chatId: string) {
  return env.CHAT_STREAM.getByName(chatId);
}

/**
 * Streams an SSE response body into the chat's Durable Object. Resolves when
 * the Durable Object has buffered the whole stream (and closed the ingest
 * request); rejects if the object rejects the ingest.
 */
export async function startChatStream(
  chatId: string,
  streamId: string,
  stream: ReadableStream<string>,
): Promise<void> {
  const stub = getChatStreamStub(chatId);
  const response = await stub.fetch(
    `https://chat-stream/ingest?streamId=${encodeURIComponent(streamId)}`,
    {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: stream.pipeThrough(new TextEncoderStream()),
    },
  );
  if (!response.ok) {
    throw new Error(`ChatStream ingest failed with ${response.status}`);
  }
}

/**
 * Returns a stream that replays the buffered stream from the start and then
 * follows live chunks, or null when the Durable Object has no such stream.
 */
export async function resumeChatStream(
  chatId: string,
  streamId: string,
): Promise<ReadableStream<Uint8Array> | null> {
  const stub = getChatStreamStub(chatId);
  const response = await stub.fetch(
    `https://chat-stream/subscribe?streamId=${encodeURIComponent(streamId)}`,
  );
  if (response.status === 204) {
    return null;
  }
  if (!response.ok || !response.body) {
    throw new Error(`ChatStream subscribe failed with ${response.status}`);
  }
  return response.body;
}
