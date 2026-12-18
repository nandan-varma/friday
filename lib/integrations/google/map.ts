import {
  type AttendeeInput,
  type Calendar as SdkCalendar,
  type CreateEventInput,
  type Event as SdkEvent,
  type EventDateTime,
  isAllDay,
  type UpdateEventInput,
} from "@calendar-sdk/core";
import { addDays, endOfDay, format, parseISO, subDays } from "date-fns";
import type { GoogleCalendarResponse } from "@/lib/schemas/calendar";
import type { Calendar as AppCalendar, CalendarEvent } from "@/types/calendar";

export interface CreateGoogleEventInput {
  summary: string;
  description?: string;
  start: Date;
  end: Date;
  location?: string;
  attendees?: string[];
  allDay?: boolean;
  timeZone?: string;
}

export interface UpdateGoogleEventInput {
  summary?: string;
  description?: string;
  start?: Date;
  end?: Date;
  location?: string;
  attendees?: string[];
  allDay?: boolean;
  timeZone?: string;
}

function mapAttendees(emails: string[]): AttendeeInput[] {
  return emails.map((email) => ({ email }));
}

function toSdkDateFields(
  start: Date,
  end: Date,
  allDay?: boolean,
  timeZone?: string,
): { start: EventDateTime; end: EventDateTime } {
  if (allDay) {
    return {
      start: { date: format(start, "yyyy-MM-dd") },
      // Google's all-day end is exclusive, while friday's is inclusive.
      end: { date: format(addDays(end, 1), "yyyy-MM-dd") },
    };
  }
  return {
    start: { dateTime: start.toISOString(), timeZone: timeZone || "UTC" },
    end: { dateTime: end.toISOString(), timeZone: timeZone || "UTC" },
  };
}

export function toCreateEventInput(
  event: CreateGoogleEventInput,
): CreateEventInput {
  const input: CreateEventInput = {
    title: event.summary,
    ...toSdkDateFields(event.start, event.end, event.allDay, event.timeZone),
  };
  if (event.description !== undefined) input.description = event.description;
  if (event.location !== undefined) input.location = event.location;
  if (event.attendees !== undefined) {
    input.attendees = mapAttendees(event.attendees);
  }
  return input;
}

export function toUpdateEventInput(
  updates: UpdateGoogleEventInput,
): UpdateEventInput {
  const input: UpdateEventInput = {};
  if (updates.summary !== undefined) input.title = updates.summary;
  if (updates.description !== undefined) {
    input.description = updates.description;
  }
  if (updates.location !== undefined) input.location = updates.location;
  if (updates.start && updates.end) {
    Object.assign(
      input,
      toSdkDateFields(
        updates.start,
        updates.end,
        updates.allDay,
        updates.timeZone,
      ),
    );
  }
  if (updates.attendees !== undefined) {
    input.attendees = mapAttendees(updates.attendees);
  }
  return input;
}

export function transformGoogleEventToCalendarEvent(
  event: SdkEvent,
  calendars: AppCalendar[],
  calendarAccessRole?: string,
): CalendarEvent {
  const calendar = calendars.find((item) => item.id === event.calendarId);

  let startDate: Date;
  let endDate: Date;
  if (isAllDay(event.start)) {
    // Google represents all-day dates as plain "YYYY-MM-DD" calendar dates,
    // not instants - `parseISO` (unlike the native `Date` constructor)
    // parses a date-only string as local midnight rather than UTC midnight,
    // which is what keeps a same-day all-day event from rendering as the
    // previous day west of UTC.
    startDate = parseISO(event.start.date);
    // The SDK exposes Google's exclusive all-day end. Represent it internally
    // as inclusive - the last instant of the last day - so duration math
    // elsewhere in the app (which assumes `end > start`) works the same as
    // for timed events.
    const exclusiveEnd = isAllDay(event.end)
      ? parseISO(event.end.date)
      : addDays(startDate, 1);
    endDate = endOfDay(subDays(exclusiveEnd, 1));
    if (endDate < startDate) endDate = endOfDay(startDate);
  } else {
    startDate = new Date(event.start.dateTime);
    endDate = isAllDay(event.end) ? new Date() : new Date(event.end.dateTime);
  }

  const hasWriteAccess =
    calendarAccessRole === "owner" || calendarAccessRole === "writer";
  const isOrganizer = event.organizer?.self === true;
  const editable = hasWriteAccess && (isOrganizer || !event.organizer);
  const attendees =
    event.attendees.length > 0
      ? event.attendees.flatMap((attendee) =>
          attendee.email ? [attendee.email] : [],
        )
      : undefined;

  return {
    id: event.id,
    title: event.title || "Untitled Event",
    description: event.description || undefined,
    start: startDate,
    end: endDate,
    calendarId: event.calendarId,
    color: calendar?.color || "blue",
    location: event.location || undefined,
    attendees,
    htmlLink: event.htmlLink || undefined,
    editable,
    allDay: event.allDay,
    recurringEventId: event.recurringEventId || undefined,
  };
}

export function toCalendarResponse(
  calendar: SdkCalendar,
): GoogleCalendarResponse | null {
  if (!calendar.id) return null;
  return {
    id: calendar.id,
    summary: calendar.name || "Untitled Calendar",
    description: calendar.description ?? undefined,
    primary: calendar.primary || undefined,
    accessRole:
      calendar.accessRole && calendar.accessRole !== "none"
        ? calendar.accessRole
        : undefined,
    backgroundColor: calendar.color ?? undefined,
  };
}
