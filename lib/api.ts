import type { z } from "zod";
import { getAuth } from "@/lib/auth";
import { getRequestHeaders } from "@/lib/request-headers";

export async function getAuthenticatedUserId(): Promise<string | null> {
  const session = await getAuth().api.getSession({
    headers: await getRequestHeaders(),
  });
  return session?.user.id ?? null;
}

export async function parseJsonBody<T extends z.ZodType>(
  request: Request,
  schema: T,
) {
  try {
    const body: unknown = await request.json();
    const result = schema.safeParse(body);
    return result.success
      ? { data: result.data, error: null }
      : {
          data: null,
          error: Response.json(
            { error: "Validation failed", details: result.error.issues },
            { status: 400 },
          ),
        };
  } catch {
    return {
      data: null,
      error: Response.json(
        { error: "Request body must be valid JSON" },
        { status: 400 },
      ),
    };
  }
}
