import type {
  Calendar as SdkCalendar,
  Event as SdkEvent,
} from "@calendar-sdk/core";
import {
  createGoogleProvider,
  type GoogleProvider,
} from "@calendar-sdk/google";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { account } from "@/db/schema/auth";
import { calendarPreference } from "@/db/schema/calendar";
import { getAuth } from "@/lib/auth";
import { createLogger } from "@/lib/logger";
import {
  type CreateGoogleEventInput,
  toCreateEventInput,
  toUpdateEventInput,
  type UpdateGoogleEventInput,
} from "./map";

export {
  toCalendarResponse,
  transformGoogleEventToCalendarEvent,
} from "./map";

const log = createLogger("google-calendar");

const selectedCalendarIdsSchema = z.array(z.string().min(1)).max(100);

// Google account linked via Better Auth (`socialProviders.google`). OAuth
// tokens and refresh live in Better Auth's own `account` table.
async function getGoogleAccount(userId: string) {
  const [row] = await getDb()
    .select()
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "google")))
    .limit(1);
  return row ?? null;
}

export async function isGoogleCalendarConnected(
  userId: string,
): Promise<boolean> {
  const googleAccount = await getGoogleAccount(userId);
  const scopes = new Set(googleAccount?.scope?.split(/[\s,]+/));
  return scopes.has("https://www.googleapis.com/auth/calendar");
}

// One provider per request, closed over the user's linked Better Auth account.
// The SDK calls getAccessToken once per HTTP request; Better Auth refreshes the
// token when it has expired.
async function createGoogleProviderForUser(
  userId: string,
): Promise<GoogleProvider> {
  const googleAccount = await getGoogleAccount(userId);
  if (!googleAccount) {
    log.warn("no linked google account", { userId });
    throw new Error("Google account not connected");
  }

  return createGoogleProvider({
    getAccessToken: async () => {
      const { accessToken } = await getAuth().api.getAccessToken({
        body: { accountId: googleAccount.id, userId },
      });
      log.debug("access token acquired", {
        userId,
        accountId: googleAccount.id,
      });
      return accessToken;
    },
  });
}

async function listGoogleCalendars(
  provider: GoogleProvider,
): Promise<SdkCalendar[]> {
  const calendars: SdkCalendar[] = [];
  for await (const calendar of provider.calendars.iterate({
    showHidden: false,
    showDeleted: false,
  })) {
    calendars.push(calendar);
  }
  return calendars;
}

async function listGoogleEvents(
  provider: GoogleProvider,
  calendarId: string,
  options?: { timeMin?: Date; timeMax?: Date; maxResults?: number },
): Promise<SdkEvent[]> {
  const page = await provider.events.list(calendarId, {
    limit: options?.maxResults || 250,
    singleEvents: true,
    orderBy: "startTime",
    timeMin: options?.timeMin,
    timeMax: options?.timeMax,
  });
  return page.items;
}

export async function fetchGoogleCalendars(
  userId: string,
): Promise<SdkCalendar[]> {
  const provider = await createGoogleProviderForUser(userId);
  const calendars = await listGoogleCalendars(provider);
  log.debug("fetched calendars", { userId, count: calendars.length });
  return calendars;
}

/** Returns a calendar only when it belongs to the authenticated user's Google account. */
export async function getGoogleCalendar(
  userId: string,
  calendarId: string,
): Promise<SdkCalendar | null> {
  const calendars = await fetchGoogleCalendars(userId);
  return calendars.find((calendar) => calendar.id === calendarId) ?? null;
}

export async function fetchGoogleEvents(
  userId: string,
  calendarId: string,
  options?: { timeMin?: Date; timeMax?: Date; maxResults?: number },
): Promise<SdkEvent[]> {
  const provider = await createGoogleProviderForUser(userId);
  const events = await listGoogleEvents(provider, calendarId, options);
  log.debug("fetched events", { userId, calendarId, count: events.length });
  return events;
}

// Returns null when the user hasn't made an explicit selection yet (as
// opposed to an empty array, which means "user unchecked everything").
export async function getSelectedCalendarIds(
  userId: string,
): Promise<string[] | null> {
  const [pref] = await getDb()
    .select()
    .from(calendarPreference)
    .where(eq(calendarPreference.userId, userId))
    .limit(1);
  if (!pref?.selectedCalendarIds) return null;

  const parsed = selectedCalendarIdsSchema.safeParse(pref.selectedCalendarIds);
  if (!parsed.success) {
    log.warn("ignoring invalid calendar preference", {
      userId,
      error: parsed.error,
    });
    return null;
  }
  return parsed.data;
}

export async function fetchAllSelectedCalendarEvents(
  userId: string,
  options?: { timeMin?: Date; timeMax?: Date },
): Promise<SdkEvent[]> {
  const provider = await createGoogleProviderForUser(userId);
  const [preference, googleCalendars] = await Promise.all([
    getSelectedCalendarIds(userId),
    listGoogleCalendars(provider),
  ]);
  // No explicit preference yet - default to every calendar rather than the
  // literal string "primary", which never matches a real calendar id.
  const calendarIds =
    preference ?? googleCalendars.map((calendar) => calendar.id);

  const allEvents: SdkEvent[] = [];

  for (const calendarId of calendarIds) {
    try {
      allEvents.push(
        ...(await listGoogleEvents(provider, calendarId, options)),
      );
    } catch (error) {
      log.error("failed to fetch events for calendar", {
        userId,
        calendarId,
        error,
      });
    }
  }

  log.info("fetched all selected calendar events", {
    userId,
    calendars: calendarIds.length,
    events: allEvents.length,
  });
  return allEvents;
}

export async function createGoogleEvent(
  userId: string,
  calendarId: string,
  event: CreateGoogleEventInput,
): Promise<SdkEvent> {
  const provider = await createGoogleProviderForUser(userId);
  const created = await provider.events.create(
    calendarId,
    toCreateEventInput(event),
  );
  log.info("created event", { userId, calendarId, eventId: created.id });
  return created;
}

export async function updateGoogleEvent(
  userId: string,
  calendarId: string,
  eventId: string,
  updates: UpdateGoogleEventInput,
): Promise<SdkEvent> {
  const provider = await createGoogleProviderForUser(userId);
  const updated = await provider.events.update(
    calendarId,
    eventId,
    toUpdateEventInput(updates),
  );
  log.info("updated event", { userId, calendarId, eventId });
  return updated;
}

export async function deleteGoogleEvent(
  userId: string,
  calendarId: string,
  eventId: string,
): Promise<void> {
  const provider = await createGoogleProviderForUser(userId);
  await provider.events.delete(calendarId, eventId);
  log.info("deleted event", { userId, calendarId, eventId });
}

export async function updateSelectedCalendars(
  userId: string,
  calendarIds: string[],
): Promise<void> {
  await getDb()
    .insert(calendarPreference)
    .values({
      userId,
      selectedCalendarIds: calendarIds,
    })
    .onConflictDoUpdate({
      target: calendarPreference.userId,
      set: {
        selectedCalendarIds: calendarIds,
        updatedAt: new Date(),
      },
    });
  log.debug("updated selected calendars", {
    userId,
    count: calendarIds.length,
  });
}
