import assert from "node:assert/strict";
import test, { before, mock } from "node:test";

let limitCalls: string[] = [];
let allow = true;

mock.module("@/lib/rate-limit-binding", {
  exports: {
    chatRateLimiter: {
      limit: async ({ key }: { key: string }) => {
        limitCalls.push(key);
        return { success: allow };
      },
    },
  },
});

let chatRatelimit: typeof import("./ratelimit")["chatRatelimit"];

before(async () => {
  ({ chatRatelimit } = await import("./ratelimit"));
});

test("chatRatelimit keys the binding on the authenticated user id", async () => {
  limitCalls = [];
  allow = true;
  const result = await chatRatelimit.limit("user-1");

  assert.equal(result.success, true);
  assert.deepEqual(limitCalls, ["user-1"]);
});

test("chatRatelimit returns the binding's rejection decision", async () => {
  limitCalls = [];
  allow = false;
  const result = await chatRatelimit.limit("user-1");

  assert.equal(result.success, false);
  assert.deepEqual(limitCalls, ["user-1"]);
});
