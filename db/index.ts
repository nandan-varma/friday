import { env, waitUntil } from "cloudflare:workers";
import { AsyncLocalStorage } from "node:async_hooks";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import * as authSchema from "./schema/auth";
import * as calendarSchema from "./schema/calendar";
import * as chatSchema from "./schema/chat";

export const schema = { ...authSchema, ...calendarSchema, ...chatSchema };
export type AppDb = NodePgDatabase<typeof schema>;

interface RequestDb {
  db: AppDb;
  client: Client;
  pending: Promise<unknown>[];
}

const requestDb = new AsyncLocalStorage<RequestDb>();

export function getDb(): AppDb {
  const store = requestDb.getStore();
  if (!store) {
    throw new Error("Database accessed outside withRequestDb()");
  }
  return store.db;
}

/**
 * Keep the request's pg client open until `work` settles. Streaming route
 * handlers use this so background callbacks (onFinish, consumeSseStream) can
 * still query the database after the handler has returned its Response.
 */
export function holdDbClient(work: Promise<unknown>): void {
  const store = requestDb.getStore();
  if (!store) {
    throw new Error("holdDbClient() called outside withRequestDb()");
  }
  store.pending.push(work);
}

/**
 * Wraps a server entry point so every database call inside it runs against a
 * fresh Hyperdrive-backed pg Client scoped to this request. Hyperdrive owns
 * the connection pool; the Worker opens and closes one client per request.
 */
export function withRequestDb<Args extends unknown[], Result>(
  handler: (...args: Args) => Promise<Result> | Result,
): (...args: Args) => Promise<Result> {
  return async (...args: Args): Promise<Result> => {
    const client = new Client({
      connectionString: env.HYPERDRIVE.connectionString,
    });
    await client.connect();
    const db = drizzle(client, { schema });
    const store: RequestDb = { db, client, pending: [] };
    try {
      return await requestDb.run(store, () => handler(...args));
    } finally {
      waitUntil(
        (async () => {
          await Promise.allSettled(store.pending);
          await client.end().catch(() => {});
        })(),
      );
    }
  };
}
