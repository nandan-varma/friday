import { toNextJsHandler } from "better-auth/next-js";
import { withRequestDb } from "@/db";
import { getAuth } from "@/lib/auth";

export const GET = withRequestDb((request: Request) =>
  toNextJsHandler(getAuth()).GET(request),
);

export const POST = withRequestDb((request: Request) =>
  toNextJsHandler(getAuth()).POST(request),
);
