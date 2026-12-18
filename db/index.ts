import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { type AppDb, schema } from "./schema";

export { schema };
export type { AppDb };

let cachedBinding: unknown;
let cachedDb: AppDb | undefined;

export function getDb(): AppDb {
  if (!cachedDb || cachedBinding !== env.DB) {
    cachedBinding = env.DB;
    cachedDb = drizzle(env.DB, { schema });
  }
  return cachedDb;
}
