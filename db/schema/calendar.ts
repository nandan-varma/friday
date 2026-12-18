import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth";

// App-level preference for which Google calendars to sync. OAuth tokens
// themselves live in Better Auth's `account` table (see lib/auth.ts
// `account.encryptOAuthTokens`), so this table only tracks selection state.
export const calendarPreference = sqliteTable("calendar_preference", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  selectedCalendarIds: text("selected_calendar_ids", { mode: "json" }).$type<
    string[]
  >(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

export type CalendarPreference = typeof calendarPreference.$inferSelect;
