import assert from "node:assert/strict";
import test, { before, beforeEach, mock } from "node:test";
import {
  AuthenticationError,
  isCalendarSdkError,
  NotFoundError,
  PermissionDeniedError,
  ProviderError,
  RateLimitError,
} from "@calendar-sdk/core";
import { account } from "@/db/schema/auth";
import { calendarPreference } from "@/db/schema/calendar";

let accountRows: Array<{ id: string; scope: string | null }> = [];
let preferenceRows: Array<{ selectedCalendarIds: string | null }> = [];
let accessToken = "test-access-token";
let getAccessTokenCalls: unknown[] = [];

mock.module("@/lib/auth", {
  exports: {
    getAuth: () => ({
      api: {
        getAccessToken: async (input: unknown) => {
          getAccessTokenCalls.push(input);
          return { accessToken };
        },
      },
    }),
  },
});

mock.module("@/db", {
  exports: {
    getDb: () => ({
      select: () => ({
        from: (table: unknown) => ({
          where: () => ({
            limit: async () => {
              if (table === account) return accountRows;
              if (table === calendarPreference) return preferenceRows;
              return [];
            },
          }),
        }),
      }),
    }),
  },
});

interface FetchCall {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

let fetchCalls: FetchCall[] = [];
let fetchResponder: (call: FetchCall) => Response | Promise<Response>;
const originalFetch = globalThis.fetch;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

let googleCalendar: typeof import("./google-calendar");

before(async () => {
  globalThis.fetch = async (input, init) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    const call: FetchCall = {
      url: new URL(String(input)),
      method: init?.method ?? "GET",
      headers,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body,
    };
    fetchCalls.push(call);
    return fetchResponder(call);
  };
  googleCalendar = await import("./google-calendar");
});

test.after(() => {
  globalThis.fetch = originalFetch;
});

beforeEach(() => {
  accountRows = [
    {
      id: "google-account-1",
      scope: "https://www.googleapis.com/auth/calendar",
    },
  ];
  preferenceRows = [];
  accessToken = "test-access-token";
  getAccessTokenCalls = [];
  fetchCalls = [];
  fetchResponder = () => jsonResponse({ items: [] });
});

function googleEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: "evt-1",
    summary: "Standup",
    start: { dateTime: "2026-01-01T09:00:00Z" },
    end: { dateTime: "2026-01-01T09:30:00Z" },
    ...overrides,
  };
}

test("uses the Better Auth access token as a Bearer token", async () => {
  accessToken = "fresh-token";
  await googleCalendar.fetchGoogleCalendars("user-1");

  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0]?.headers.authorization, "Bearer fresh-token");
  assert.deepEqual(getAccessTokenCalls, [
    { body: { accountId: "google-account-1", userId: "user-1" } },
  ]);
});

test("rejects when the user has no linked Google account", async () => {
  accountRows = [];
  await assert.rejects(
    googleCalendar.fetchGoogleCalendars("user-1"),
    /Google account not connected/,
  );
  assert.equal(fetchCalls.length, 0);
});

test("lists calendars with showHidden=false and showDeleted=false", async () => {
  fetchResponder = () =>
    jsonResponse({
      items: [
        {
          id: "primary",
          summary: "Main",
          backgroundColor: "#abc",
          accessRole: "owner",
          primary: true,
        },
      ],
    });

  const calendars = await googleCalendar.fetchGoogleCalendars("user-1");

  assert.equal(fetchCalls.length, 1);
  const call = fetchCalls[0];
  assert.equal(call?.method, "GET");
  assert.equal(call?.url.pathname, "/calendar/v3/users/me/calendarList");
  assert.equal(call?.url.searchParams.get("showHidden"), "false");
  assert.equal(call?.url.searchParams.get("showDeleted"), "false");
  assert.equal(calendars[0]?.id, "primary");
  assert.equal(calendars[0]?.name, "Main");
  assert.equal(calendars[0]?.color, "#abc");
});

test("lists events with the expected query parameters", async () => {
  fetchResponder = () => jsonResponse({ items: [] });
  const timeMin = new Date("2026-01-01T00:00:00Z");
  const timeMax = new Date("2026-02-01T00:00:00Z");

  await googleCalendar.fetchGoogleEvents("user-1", "work@example.com", {
    timeMin,
    timeMax,
    maxResults: 250,
  });

  assert.equal(fetchCalls.length, 1);
  const call = fetchCalls[0];
  assert.equal(call?.method, "GET");
  assert.equal(
    call?.url.pathname,
    `/calendar/v3/calendars/${encodeURIComponent("work@example.com")}/events`,
  );
  assert.equal(call?.url.searchParams.get("maxResults"), "250");
  assert.equal(call?.url.searchParams.get("singleEvents"), "true");
  assert.equal(call?.url.searchParams.get("orderBy"), "startTime");
  assert.equal(call?.url.searchParams.get("timeMin"), timeMin.toISOString());
  assert.equal(call?.url.searchParams.get("timeMax"), timeMax.toISOString());
  assert.deepEqual([...(call?.url.searchParams.keys() ?? [])].sort(), [
    "maxResults",
    "orderBy",
    "singleEvents",
    "timeMax",
    "timeMin",
  ]);
});

test("defaults the events limit to 250", async () => {
  fetchResponder = () => jsonResponse({ items: [] });
  await googleCalendar.fetchGoogleEvents("user-1", "primary");
  assert.equal(fetchCalls[0]?.url.searchParams.get("maxResults"), "250");
});

test("creates an all-day event with exclusive end and attendees", async () => {
  fetchResponder = () =>
    jsonResponse(
      googleEvent({
        summary: "Conference",
        start: { date: "2026-08-08" },
        end: { date: "2026-08-10" },
      }),
      200,
    );

  const created = await googleCalendar.createGoogleEvent("user-1", "primary", {
    summary: "Conference",
    description: "desc",
    location: "Room",
    start: new Date(2026, 7, 8),
    end: new Date(2026, 7, 9),
    allDay: true,
    attendees: ["a@example.com", "b@example.com"],
  });

  assert.equal(created.id, "evt-1");
  assert.equal(fetchCalls.length, 1);
  const call = fetchCalls[0];
  assert.equal(call?.method, "POST");
  assert.equal(call?.url.pathname, "/calendar/v3/calendars/primary/events");
  assert.deepEqual(call?.body, {
    summary: "Conference",
    description: "desc",
    location: "Room",
    start: { date: "2026-08-08" },
    end: { date: "2026-08-10" },
    attendees: [{ email: "a@example.com" }, { email: "b@example.com" }],
  });
});

test("creates a timed event with timeZone", async () => {
  fetchResponder = () => jsonResponse(googleEvent());
  const start = new Date("2026-01-01T09:00:00-08:00");
  const end = new Date("2026-01-01T09:30:00-08:00");

  await googleCalendar.createGoogleEvent("user-1", "primary", {
    summary: "Call",
    start,
    end,
    timeZone: "America/Los_Angeles",
  });

  const call = fetchCalls[0];
  assert.equal(call?.method, "POST");
  assert.deepEqual(call?.body, {
    summary: "Call",
    start: {
      dateTime: "2026-01-01T17:00:00.000Z",
      timeZone: "America/Los_Angeles",
    },
    end: {
      dateTime: "2026-01-01T17:30:00.000Z",
      timeZone: "America/Los_Angeles",
    },
  });
});

test("updates with a partial PATCH without a prior list", async () => {
  fetchResponder = () =>
    jsonResponse(googleEvent({ summary: "Renamed", description: "" }));

  const updated = await googleCalendar.updateGoogleEvent(
    "user-1",
    "primary",
    "evt-1",
    { summary: "Renamed", description: "" },
  );

  assert.equal(updated.title, "Renamed");
  assert.equal(fetchCalls.length, 1);
  const call = fetchCalls[0];
  assert.equal(call?.method, "PATCH");
  assert.equal(
    call?.url.pathname,
    "/calendar/v3/calendars/primary/events/evt-1",
  );
  assert.deepEqual(call?.body, { summary: "Renamed", description: "" });
});

test("updates all-day dates and attendees in a PATCH", async () => {
  fetchResponder = () =>
    jsonResponse(
      googleEvent({
        start: { date: "2026-08-08" },
        end: { date: "2026-08-10" },
      }),
    );

  await googleCalendar.updateGoogleEvent("user-1", "primary", "evt-1", {
    start: new Date(2026, 7, 8),
    end: new Date(2026, 7, 9),
    allDay: true,
    attendees: ["a@example.com"],
  });

  assert.equal(fetchCalls.length, 1);
  assert.deepEqual(fetchCalls[0]?.body, {
    start: { date: "2026-08-08" },
    end: { date: "2026-08-10" },
    attendees: [{ email: "a@example.com" }],
  });
});

test("deletes with DELETE without a prior list", async () => {
  fetchResponder = () => new Response(null, { status: 204 });

  await googleCalendar.deleteGoogleEvent("user-1", "primary", "evt-1");

  assert.equal(fetchCalls.length, 1);
  const call = fetchCalls[0];
  assert.equal(call?.method, "DELETE");
  assert.equal(
    call?.url.pathname,
    "/calendar/v3/calendars/primary/events/evt-1",
  );
  assert.equal(call?.body, undefined);
});

test("treats a 404 on delete as success", async () => {
  fetchResponder = () =>
    jsonResponse({ error: { code: 404, message: "Not Found" } }, 404);

  await googleCalendar.deleteGoogleEvent("user-1", "primary", "missing");
  assert.equal(fetchCalls.length, 1);
});

test("isolates a failing calendar when fetching selected calendars", async () => {
  preferenceRows = [{ selectedCalendarIds: JSON.stringify(["bad", "good"]) }];
  fetchResponder = (call) => {
    if (call.url.pathname.endsWith("/users/me/calendarList")) {
      return jsonResponse({
        items: [
          { id: "bad", summary: "Bad", accessRole: "reader" },
          { id: "good", summary: "Good", accessRole: "owner" },
        ],
      });
    }
    if (call.url.pathname.includes("/calendars/bad/events")) {
      return jsonResponse(
        {
          error: {
            code: 403,
            message: "Forbidden",
            errors: [{ reason: "forbidden" }],
          },
        },
        403,
      );
    }
    return jsonResponse({
      items: [googleEvent({ id: "evt-good", summary: "Good event" })],
    });
  };

  const events = await googleCalendar.fetchAllSelectedCalendarEvents("user-1");

  assert.equal(events.length, 1);
  assert.equal(events[0]?.id, "evt-good");
  assert.equal(events[0]?.calendarId, "good");
  assert.equal(fetchCalls.length, 3);
});

test("maps 401 to a typed AuthenticationError", async () => {
  fetchResponder = () =>
    jsonResponse({ error: { code: 401, message: "Invalid Credentials" } }, 401);

  await assert.rejects(
    googleCalendar.fetchGoogleCalendars("user-1"),
    (error: unknown) => {
      assert.ok(isCalendarSdkError(error));
      assert.ok(error instanceof AuthenticationError);
      assert.equal(error.code, "AUTH_REQUIRED");
      assert.equal(error.status, 401);
      return true;
    },
  );
  assert.equal(fetchCalls.length, 1);
});

test("maps 403 to a typed PermissionDeniedError", async () => {
  fetchResponder = () =>
    jsonResponse(
      {
        error: {
          code: 403,
          message: "Forbidden",
          errors: [{ reason: "forbidden" }],
        },
      },
      403,
    );

  await assert.rejects(
    googleCalendar.fetchGoogleEvents("user-1", "primary"),
    (error: unknown) => {
      assert.ok(error instanceof PermissionDeniedError);
      assert.equal(error.code, "PERMISSION_DENIED");
      assert.equal(error.status, 403);
      return true;
    },
  );
  assert.equal(fetchCalls.length, 1);
});

test("maps 404 to a typed NotFoundError", async () => {
  fetchResponder = () =>
    jsonResponse({ error: { code: 404, message: "Not Found" } }, 404);

  await assert.rejects(
    googleCalendar.fetchGoogleEvents("user-1", "missing"),
    (error: unknown) => {
      assert.ok(error instanceof NotFoundError);
      assert.equal(error.code, "NOT_FOUND");
      assert.equal(error.status, 404);
      return true;
    },
  );
  assert.equal(fetchCalls.length, 1);
});

test("maps 429 to a typed RateLimitError with retryAfterMs", async () => {
  fetchResponder = () =>
    new Response(
      JSON.stringify({
        error: {
          code: 429,
          message: "Rate limit exceeded",
          errors: [{ reason: "rateLimitExceeded" }],
        },
      }),
      {
        status: 429,
        headers: {
          "content-type": "application/json",
          "retry-after": "0",
        },
      },
    );

  await assert.rejects(
    googleCalendar.fetchGoogleEvents("user-1", "primary"),
    (error: unknown) => {
      assert.ok(error instanceof RateLimitError);
      assert.equal(error.code, "RATE_LIMITED");
      assert.equal(error.status, 429);
      assert.equal(error.retryable, true);
      assert.equal(error.retryAfterMs, 0);
      return true;
    },
  );
  assert.equal(fetchCalls.length, 3);
});

test("maps 5xx to a retryable typed ProviderError", async () => {
  fetchResponder = () =>
    new Response(
      JSON.stringify({ error: { code: 500, message: "Backend Error" } }),
      {
        status: 500,
        headers: {
          "content-type": "application/json",
          "retry-after": "0",
        },
      },
    );

  await assert.rejects(
    googleCalendar.fetchGoogleCalendars("user-1"),
    (error: unknown) => {
      assert.ok(error instanceof ProviderError);
      assert.equal(error.code, "PROVIDER_ERROR");
      assert.equal(error.status, 500);
      assert.equal(error.retryable, true);
      return true;
    },
  );
  assert.equal(fetchCalls.length, 3);
});
