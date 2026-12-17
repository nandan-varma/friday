# CLAUDE.md

Friday: a Next.js 16 App Router calendar app with Google Calendar sync and an AI chat assistant, running on Cloudflare Workers via vinext (Next.js APIs on Vite).

## Commands

- Dev server: `pnpm dev:vinext` (vinext on Vite, port 3000 — must match `APP_URL` / `NEXT_PUBLIC_APP_URL`, see Testing below). `pnpm dev` (next dev) still works.
- Build: `pnpm run build:vinext` (Cloudflare Worker output); preview built Worker: `pnpm run start:vinext`
- Deploy: `pnpm run deploy:vinext` (Worker `friday`, friday.nandanvarma.com)
- Typecheck: `pnpm exec tsc --noEmit` (run `pnpm exec cf workers types` after changing bindings in `cloudflare.config.ts`)
- Lint: `pnpm lint` / format: `pnpm format` (check-only: `pnpm format:check`) / both: `pnpm check` — Biome, not ESLint/Prettier
- Unit + integration tests: `pnpm test` (single file: `pnpm exec tsx --experimental-test-module-mocks --test path/to/file.test.ts` — see gotcha below)
- E2e tests: `pnpm test:e2e` (Playwright, starts/reuses `pnpm dev:vinext` on :3000)
- Clean-checkout smoke test: `pnpm test:smoke` (clones current HEAD into `/tmp`, installs, typechecks, lints, builds with vinext, tests — only sees committed state)
- DB: `pnpm db:generate` / `pnpm db:migrate` / `pnpm db:studio` (Drizzle)

Configuration is split by runtime:
- Worker bindings/secrets are declared in `cloudflare.config.ts` and read via `import { env } from "cloudflare:workers"`: `APP_URL` (server-side app URL, per mode), `HYPERDRIVE` (Neon Postgres via node-postgres), `CHAT_RATE_LIMITER` (Workers Rate Limiting, 20/60s, namespace 2001), `CHAT_STREAM` (ChatStream Durable Object, one per chat id, owns the resumable SSE buffer), and secrets `AUTH_SECRET`, `GOOGLE_CREDENTIALS` (JSON), `OPENAI_API_KEY`. For local vinext dev put secrets in `.dev.vars` (see `.dev.vars.example`).
- `NEXT_PUBLIC_APP_URL` is the build-time client URL (inlined by vinext; must match the server `APP_URL`).
- `DATABASE_URL` is only for Node tooling (drizzle-kit, e2e teardown, smoke). Local vinext dev connects Hyperdrive through `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` (set in the shell or `.env.local`; Cloudflare's Vite plugin copies `CLOUDFLARE_*` env-file values to process.env).

## Architecture

- Route groups: `app/(app)` = authenticated pages + API routes, `app/(auth)` = sign-in/up pages + Better Auth's catch-all route, `app/(compliance)` = static legal pages. Access control for `(app)` happens in `proxy.ts`, not per-page.
- **`proxy.ts` is Next 16's replacement for `middleware.ts`** — the exported function is named `proxy`, not `middleware`. Don't go looking for a `middleware.ts`.
- OAuth tokens live in Better Auth's own `account` table (`db/schema/auth.ts`), encrypted via `encryptOAuthTokens`. App-specific state (which calendars are synced) is a separate `calendar_preference` table.
- The AI chat agent (`agents/chat-agent.ts`, tools in `tools/calendar-tools.ts`, prompt in `prompts/system-prompts.ts`) is a `ToolLoopAgent` from the `ai` SDK; `app/(app)/api/chat/route.ts` persists history via `lib/chat-store.ts` and pumps the SSE stream into the chat's `ChatStream` Durable Object (`workers/chat-stream.ts`, exported via `server-entry.ts`) through `lib/chat-stream.ts`. `GET /api/chat/[id]/stream` replays the DO buffer and follows live chunks; the DO alarm clears finished buffers.
- Database access goes through `withRequestDb` (`db/index.ts`): route handlers, `proxy.ts` and Better Auth's catch-all route are wrapped so each request gets its own Hyperdrive-backed `pg` Client via AsyncLocalStorage. Server modules call `getDb()` / `getAuth()` inside a request. Streaming chat handlers keep the client alive with `holdDbClient(promise)` until `onFinish` and `consumeSseStream` settle.
- Google Calendar is called with typed `fetch` against the REST API (`lib/integrations/google/google-calendar.ts`), using Better Auth's `getAccessToken` for OAuth tokens. Do not add `googleapis` back (Node-only).
- `lib/logger.ts`'s `createLogger` is currently a no-op stub — all levels are silent. Don't assume `log.debug`/`log.info` calls anywhere in the codebase actually print anything.

## Testing conventions

- Unit/integration tests use Node's built-in `node:test` (not Jest/Vitest), run through `tsx`. `pnpm test`'s `--experimental-test-module-mocks` flag is required for `mock.module` to work.
- To isolate a route/module from the database or external APIs, mock the _leaf_ dependency (`@/lib/auth` with `getAuth`, `@/db` with `withRequestDb`/`holdDbClient`, `@/lib/integrations/google/google-calendar`, `@/lib/rate-limit-binding`, `@/lib/chat-stream`, `@/agents/chat-agent` with `getChatAgent`) rather than `@/lib/api` itself — that keeps real code like `parseJsonBody` under test instead of reimplementing it in the mock. Modules that import `cloudflare:workers` cannot be loaded in plain Node tests; keep binding access behind a small mockable module.
- `mock.module()` must be called before the module under test is first imported anywhere in that file/process — re-registering a mock after an earlier unmocked import is silently ineffective (stale binding). The established pattern: register one mock per dependency at module scope using a mutable outer-scope variable, dynamically `import()` the module under test once in a `before()` hook, then mutate the variable per test instead of re-mocking.
- Explicit single-file test runs break on paths containing brackets (e.g. `app/(app)/api/chat/[id]/stream/route.test.ts`) — the runner treats the CLI argument as a glob and `[id]` doesn't match itself. Run the full `pnpm test` glob, or a narrower glob, instead.
- Playwright e2e (`e2e/`) runs against the **real dev Neon database** pointed to by `DATABASE_URL`, not a mock or a separate test DB — it signs up throwaway `e2e-*@friday-test.local` users and `e2e/global-teardown.ts` deletes them afterward with `pg`. It runs against `pnpm dev:vinext` on port 3000 (Better Auth validates the request origin against `APP_URL`/`NEXT_PUBLIC_APP_URL`), so local e2e needs `.dev.vars` and `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` set.
- Zod v4 gotcha (bit us in `app/(app)/api/events/route.ts`): `.extend()` throws on a schema built with `.superRefine()`/`.refine()` — use `.safeExtend()` instead. `.merge()` doesn't throw but silently drops a `.refine()` from the merged-in schema, so a refinement composed via `.merge()` needs re-checking manually where it's used.

Code style (imports, component patterns, naming) is documented separately in `AGENTS.md` — everything between its `BEGIN:nextjs-agent-rules`/`END` markers is auto-regenerated by `next dev`, so don't hand-edit that block.
