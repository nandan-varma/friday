import type { DrizzleD1Database } from "drizzle-orm/d1";
import * as auth from "./auth";
import * as calendar from "./calendar";
import * as chat from "./chat";

export const schema = { ...auth, ...calendar, ...chat };
export type AppDb = DrizzleD1Database<typeof schema>;
