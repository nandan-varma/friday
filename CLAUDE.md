# CLAUDE.md

Friday: a Next.js 16 App Router calendar app with Google Calendar sync and an AI chat assistant, running on Cloudflare Workers via vinext (Next.js APIs on Vite).

## Commands

- Dev server: `pnpm dev` (vinext on Vite, port 3000 — must match `APP_URL` / `NEXT_PUBLIC_APP_URL`, see Testing below)
- Build: `pnpm run build` (Cloudflare Worker output); preview built Worker: `pnpm run start`
- Deploy: `pnpm run deploy` (Worker `friday`, friday.nandanvarma.com)
- Typecheck: `pnpm exec tsc --noEmit` (run `pnpm exec cf workers types` after changing bindings in `cloudflare.config.ts`)
- Lint: `pnpm lint` / format: `pnpm format` (check-only: `pnpm format:check`) / both: `pnpm check` — Biome, not ESLint/Prettier
- Unit + integration tests: `pnpm test` (single file: `pnpm exec tsx --experimental-test-module-mocks --test path/to/file.test.ts` — see gotcha below)
- E2e tests: `pnpm test:e2e` (Playwright, starts/reuses `pnpm dev` on :3000)
- Clean-checkout smoke test: `pnpm test:smoke` (clones current HEAD into `/tmp`, installs, typechecks, lints, builds with vinext, tests — only sees committed state)
- DB: `pnpm db:generate` (Drizzle migrations); apply to D1 with `pnpm exec cf d1 migrations apply <database-id> --dir drizzle`

Configuration is split by runtime:

- Worker bindings/secrets are declared in `cloudflare.config.ts` and read via `import { env } from "cloudflare:workers"`: `APP_URL` (server-side app URL, per mode), `DB` (Cloudflare D1, queried with Drizzle's `drizzle-orm/d1`), `CHAT_RATE_LIMITER` (Workers Rate Limiting, 20/60s, namespace 2001), `CHAT_STREAM` (ChatStream Durable Object, one per chat id, owns the resumable SSE buffer), and secrets `AUTH_SECRET`, `GOOGLE_CREDENTIALS` (JSON), `OPENAI_API_KEY`. For local vinext dev put secrets in `.dev.vars` (see `.dev.vars.example`).
- `NEXT_PUBLIC_APP_URL` is the build-time client URL (inlined by vinext; must match the server `APP_URL`).

## Architecture

- Route groups: `app/(app)` = authenticated pages + API routes, `app/(auth)` = sign-in/up pages + Better Auth's catch-all route, `app/(compliance)` = static legal pages. Access control for `(app)` happens in `proxy.ts`, not per-page.
- **`proxy.ts` is Next 16's replacement for `middleware.ts`** — the exported function is named `proxy`, not `middleware`. Don't go looking for a `middleware.ts`.
- OAuth tokens live in Better Auth's own `account` table (`db/schema/auth.ts`), encrypted via `encryptOAuthTokens`. App-specific state (which calendars are synced) is a separate `calendar_preference` table.
- The AI chat agent (`agents/chat-agent.ts`, tools in `tools/calendar-tools.ts`, prompt in `prompts/system-prompts.ts`) is a `ToolLoopAgent` from the `ai` SDK; `app/(app)/api/chat/route.ts` persists history via `lib/chat-store.ts` and pumps the SSE stream into the chat's `ChatStream` Durable Object (`workers/chat-stream.ts`, exported via `server-entry.ts`) through `lib/chat-stream.ts`. `GET /api/chat/[id]/stream` replays the DO buffer and follows live chunks; the DO alarm clears finished buffers.
- Database access goes through `getDb()` (`db/index.ts`), which lazily wraps the `DB` D1 binding with Drizzle and the schema in `db/schema` (generated auth tables plus app tables). `getAuth()` in `lib/auth.ts` builds Better Auth with `drizzleAdapter(db, { provider: "sqlite", schema })` and the config factory in `lib/auth-config.ts`. There is no Node driver, connection pool or request-scoped DB wrapper.
- Google Calendar is called through `@calendar-sdk/google` (`lib/integrations/google/google-calendar.ts`): a per-request `createGoogleProvider` whose `getAccessToken` closure uses Better Auth's `api.getAccessToken`. Friday's event/calendar mapping lives in `lib/integrations/google/map.ts`.
- `lib/logger.ts`'s `createLogger` is currently a no-op stub — all levels are silent. Don't assume `log.debug`/`log.info` calls anywhere in the codebase actually print anything.

## Testing conventions

- Unit/integration tests use Node's built-in `node:test` (not Jest/Vitest), run through `tsx`. `pnpm test`'s `--experimental-test-module-mocks` flag is required for `mock.module` to work.
- To isolate a route/module from the database or external APIs, mock the _leaf_ dependency (`@/lib/auth` with `getAuth`, `@/db` with `getDb`, `@/lib/integrations/google/google-calendar`, `@/lib/rate-limit-binding`, `@/lib/chat-stream`, `@/agents/chat-agent` with `getChatAgent`) rather than `@/lib/api` itself — that keeps real code like `parseJsonBody` under test instead of reimplementing it in the mock. Modules that import `cloudflare:workers` cannot be loaded in plain Node tests; keep binding access behind a small mockable module.
- `mock.module()` must be called before the module under test is first imported anywhere in that file/process — re-registering a mock after an earlier unmocked import is silently ineffective (stale binding). The established pattern: register one mock per dependency at module scope using a mutable outer-scope variable, dynamically `import()` the module under test once in a `before()` hook, then mutate the variable per test instead of re-mocking.
- Explicit single-file test runs break on paths containing brackets (e.g. `app/(app)/api/chat/[id]/stream/route.test.ts`) — the runner treats the CLI argument as a glob and `[id]` doesn't match itself. Run the full `pnpm test` glob, or a narrower glob, instead.
- Playwright e2e (`e2e/`) runs against `pnpm dev` on port 3000 (Better Auth validates the request origin against `APP_URL`/`NEXT_PUBLIC_APP_URL`), using the local dev D1 database; it signs up throwaway `e2e-*@friday-test.local` users. Local e2e needs `.dev.vars` and the local D1 migration applied.
- Zod v4 gotcha (bit us in `app/(app)/api/events/route.ts`): `.extend()` throws on a schema built with `.superRefine()`/`.refine()` — use `.safeExtend()` instead. `.merge()` doesn't throw but silently drops a `.refine()` from the merged-in schema, so a refinement composed via `.merge()` needs re-checking manually where it's used.

Code style (imports, component patterns, naming) is documented separately in `AGENTS.md`.
