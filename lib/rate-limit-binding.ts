import { env } from "cloudflare:workers";

export const chatRateLimiter = env.CHAT_RATE_LIMITER;
