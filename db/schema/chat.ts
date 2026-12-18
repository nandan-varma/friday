import type { UIMessage } from "ai";
import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth";

// Persisted chat sessions, used for both history and resumable AI SDK streams.
export const chat = sqliteTable(
  "chat",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    messages: text("messages", { mode: "json" })
      .$type<UIMessage[]>()
      .notNull()
      .default([]),
    activeStreamId: text("active_stream_id"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [index("chat_userId_idx").on(table.userId)],
);

export type Chat = typeof chat.$inferSelect;
