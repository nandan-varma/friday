import assert from "node:assert/strict";
import test, { before, mock } from "node:test";

let currentSession: { user: { id: string } } | null = {
  user: { id: "user-1" },
};
mock.module("@/lib/auth", {
  exports: {
    getAuth: () => ({
      api: { getSession: async () => currentSession },
    }),
  },
});
mock.module("@/lib/request-headers", {
  exports: { getRequestHeaders: async () => new Headers() },
});
mock.module("@/db", {
  exports: {
    withRequestDb: <Args extends unknown[]>(
      handler: (...args: Args) => unknown,
    ) => handler,
    holdDbClient: () => {},
  },
});

let chatRow: { activeStreamId: string | null } | null = null;
mock.module("@/lib/chat-store", {
  exports: { readChat: async () => chatRow },
});

let resumeResult: ReadableStream | null = null;
let resumeCalls: Array<{ chatId: string; streamId: string }> = [];
mock.module("@/lib/chat-stream", {
  exports: {
    resumeChatStream: async (chatId: string, streamId: string) => {
      resumeCalls.push({ chatId, streamId });
      return resumeResult;
    },
  },
});

let GET: typeof import("./route")["GET"];

before(async () => {
  ({ GET } = await import("./route"));
});

test.beforeEach(() => {
  currentSession = { user: { id: "user-1" } };
  chatRow = null;
  resumeResult = null;
  resumeCalls = [];
});

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

test("GET returns 401 when there is no authenticated user", async () => {
  currentSession = null;
  const response = await GET(new Request("http://localhost"), params("chat-1"));
  assert.equal(response.status, 401);
});

test("GET returns 204 when the chat has no active stream", async () => {
  chatRow = { activeStreamId: null };
  const response = await GET(new Request("http://localhost"), params("chat-1"));
  assert.equal(response.status, 204);
  assert.equal(resumeCalls.length, 0);
});

test("GET returns 204 when the Durable Object has no buffered stream", async () => {
  chatRow = { activeStreamId: "stream-1" };
  resumeResult = null;
  const response = await GET(new Request("http://localhost"), params("chat-1"));
  assert.equal(response.status, 204);
  assert.deepEqual(resumeCalls, [{ chatId: "chat-1", streamId: "stream-1" }]);
});

test("GET resumes the active stream from the chat's Durable Object", async () => {
  resumeResult = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("chunk"));
      controller.close();
    },
  });
  chatRow = { activeStreamId: "stream-1" };
  const response = await GET(new Request("http://localhost"), params("chat-1"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  const text = await response.text();
  assert.equal(text, "chunk");
  assert.deepEqual(resumeCalls, [{ chatId: "chat-1", streamId: "stream-1" }]);
});
