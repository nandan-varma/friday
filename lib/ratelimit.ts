import { chatRateLimiter } from "@/lib/rate-limit-binding";

// 20 chat messages per minute per user, enforced by the Workers Rate Limiting
// binding (CHAT_RATE_LIMITER). The binding returns a decision rather than
// throwing; the caller still treats a failed check as best-effort.
export const chatRatelimit = {
  async limit(identifier: string): Promise<{ success: boolean }> {
    return chatRateLimiter.limit({ key: identifier });
  },
};
