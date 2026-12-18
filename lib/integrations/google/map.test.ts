import assert from "node:assert/strict";
import test from "node:test";
import type { Event as SdkEvent } from "@calendar-sdk/core";
import { endOfDay, parseISO } from "date-fns";
import {
  toCalendarResponse,
  toCreateEventInput,
  toUpdateEventInput,
  transformGoogleEventToCalendarEvent,
} from "./map";

function eventFixture(overrides: Partial<SdkEvent> = {}): SdkEvent {
  return {
    id: "evt-1",
    calendarId: "primary",
    title: "Standup",
    start: { dateTime: "2026-01-01T09:00:00Z" },
    end: { dateTime: "2026-01-01T09:30:00Z" },
    allDay: false,
    status: "confirmed",
    transparency: "opaque",
    visibility: "default",
    attendees: [],
    recurrenceMaster: true,
    attachments: [],
    raw: {},
    ...overrides,
  };
}

const appCalendars = [
  { id: "primary", name: "Primary", color: "blue", checked: true },
];

test("maps a timed event with attendees, htmlLink and color", () => {
  const mapped = transformGoogleEventToCalendarEvent(
    eventFixture({
      title: "",
      description: "Daily sync",
      location: "Room 1",
      attendees: [
        { email: "a@example.com", responseStatus: "accepted" },
        { email: "b@example.com", responseStatus: "needsAction" },
      ],
      htmlLink: "https://calendar.google.com/event?eid=1",
      recurringEventId: "series-1",
      organizer: { email: "me@example.com", self: true },
    }),
    appCalendars,
    "owner",
  );

  assert.equal(mapped.id, "evt-1");
  assert.equal(mapped.title, "Untitled Event");
  assert.equal(mapped.description, "Daily sync");
  assert.equal(mapped.location, "Room 1");
  assert.deepEqual(mapped.attendees, ["a@example.com", "b@example.com"]);
  assert.equal(mapped.htmlLink, "https://calendar.google.com/event?eid=1");
  assert.equal(mapped.recurringEventId, "series-1");
  assert.equal(mapped.calendarId, "primary");
  assert.equal(mapped.color, "blue");
  assert.equal(mapped.editable, true);
  assert.equal(mapped.allDay, false);
  assert.deepEqual(mapped.start, new Date("2026-01-01T09:00:00Z"));
  assert.deepEqual(mapped.end, new Date("2026-01-01T09:30:00Z"));
});

test("converts Google's exclusive all-day end to an inclusive friday end", () => {
  const mapped = transformGoogleEventToCalendarEvent(
    eventFixture({
      start: { date: "2026-08-08" },
      end: { date: "2026-08-10" },
      allDay: true,
    }),
    appCalendars,
  );

  assert.equal(mapped.allDay, true);
  assert.deepEqual(mapped.start, parseISO("2026-08-08"));
  assert.deepEqual(mapped.end, endOfDay(parseISO("2026-08-09")));
});

test("clamps a backwards all-day end to the end of the start day", () => {
  const mapped = transformGoogleEventToCalendarEvent(
    eventFixture({
      start: { date: "2026-08-08" },
      end: { date: "2026-08-08" },
      allDay: true,
    }),
    appCalendars,
  );
  assert.deepEqual(mapped.end, endOfDay(parseISO("2026-08-08")));
});

test("computes editable from access role and organizer.self", () => {
  const owned = eventFixture({
    organizer: { email: "me@example.com", self: true },
  });
  const someoneElse = eventFixture({
    organizer: { email: "other@example.com" },
  });
  const noOrganizer = eventFixture({ organizer: undefined });

  assert.equal(
    transformGoogleEventToCalendarEvent(owned, appCalendars, "owner").editable,
    true,
  );
  assert.equal(
    transformGoogleEventToCalendarEvent(owned, appCalendars, "writer").editable,
    true,
  );
  assert.equal(
    transformGoogleEventToCalendarEvent(owned, appCalendars, "reader").editable,
    false,
  );
  assert.equal(
    transformGoogleEventToCalendarEvent(someoneElse, appCalendars, "owner")
      .editable,
    false,
  );
  assert.equal(
    transformGoogleEventToCalendarEvent(noOrganizer, appCalendars, "writer")
      .editable,
    true,
  );
  assert.equal(
    transformGoogleEventToCalendarEvent(noOrganizer, appCalendars).editable,
    false,
  );
});

test("falls back to the blue color when the calendar is unknown", () => {
  const mapped = transformGoogleEventToCalendarEvent(
    eventFixture({ calendarId: "unknown" }),
    appCalendars,
  );
  assert.equal(mapped.color, "blue");
});

test("builds a create input with exclusive all-day end and attendees", () => {
  const input = toCreateEventInput({
    summary: "Conference",
    description: "desc",
    location: "Room",
    start: new Date(2026, 7, 8),
    end: new Date(2026, 7, 9),
    allDay: true,
    attendees: ["a@example.com", "b@example.com"],
  });

  assert.deepEqual(input, {
    title: "Conference",
    description: "desc",
    location: "Room",
    start: { date: "2026-08-08" },
    end: { date: "2026-08-10" },
    attendees: [{ email: "a@example.com" }, { email: "b@example.com" }],
  });
});

test("builds a timed create input with timeZone and UTC default", () => {
  const start = new Date("2026-01-01T09:00:00-08:00");
  const end = new Date("2026-01-01T09:30:00-08:00");

  assert.deepEqual(
    toCreateEventInput({
      summary: "Call",
      start,
      end,
      timeZone: "America/Los_Angeles",
    }),
    {
      title: "Call",
      start: {
        dateTime: "2026-01-01T17:00:00.000Z",
        timeZone: "America/Los_Angeles",
      },
      end: {
        dateTime: "2026-01-01T17:30:00.000Z",
        timeZone: "America/Los_Angeles",
      },
    },
  );
  assert.deepEqual(toCreateEventInput({ summary: "Call", start, end }), {
    title: "Call",
    start: { dateTime: "2026-01-01T17:00:00.000Z", timeZone: "UTC" },
    end: { dateTime: "2026-01-01T17:30:00.000Z", timeZone: "UTC" },
  });
});

test("builds a partial update input with only the supplied fields", () => {
  assert.deepEqual(toUpdateEventInput({ summary: "Renamed" }), {
    title: "Renamed",
  });
  assert.deepEqual(
    toUpdateEventInput({ description: "", location: "Room 2" }),
    { description: "", location: "Room 2" },
  );
  assert.deepEqual(toUpdateEventInput({ start: new Date(2026, 7, 8) }), {});
  assert.deepEqual(
    toUpdateEventInput({
      start: new Date(2026, 7, 8),
      end: new Date(2026, 7, 9),
      allDay: true,
      attendees: ["a@example.com"],
    }),
    {
      start: { date: "2026-08-08" },
      end: { date: "2026-08-10" },
      attendees: [{ email: "a@example.com" }],
    },
  );
});

test("maps SDK calendars to the route response shape", () => {
  assert.deepEqual(
    toCalendarResponse({
      id: "primary",
      name: "Main",
      description: "desc",
      primary: true,
      accessRole: "owner",
      color: "#fff",
      hidden: false,
      readOnly: false,
      raw: {},
    }),
    {
      id: "primary",
      summary: "Main",
      description: "desc",
      primary: true,
      accessRole: "owner",
      backgroundColor: "#fff",
    },
  );
  assert.equal(
    toCalendarResponse({
      id: "",
      name: "Missing id",
      primary: false,
      accessRole: "none",
      hidden: false,
      readOnly: true,
      raw: {},
    }),
    null,
  );
  assert.deepEqual(
    toCalendarResponse({
      id: "cal-2",
      name: "",
      primary: false,
      accessRole: "none",
      hidden: false,
      readOnly: true,
      raw: {},
    }),
    {
      id: "cal-2",
      summary: "Untitled Calendar",
      description: undefined,
      primary: undefined,
      accessRole: undefined,
      backgroundColor: undefined,
    },
  );
});
