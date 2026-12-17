# Friday

A calendar app for busy people: Google Calendar sync, an AI assistant that can read and edit your schedule, and a focused day/week/month/agenda view.

## Stack

- [vinext](https://vinext.dev) (Next.js 16 App Router running on Vite) deployed as a Cloudflare Worker
- [Better Auth](https://www.better-auth.com) (email/password, passkeys, Google OAuth) with Drizzle ORM on Neon Postgres via Cloudflare Hyperdrive
- AI SDK v7 (`ToolLoopAgent` + OpenAI) with per-chat resumable streams in a Durable Object
- Cloudflare Workers Rate Limiting binding for chat rate limits
- Tailwind CSS v4, shadcn/ui, Base UI

## Development

```bash
pnpm install
cp .env.example .env.local      # fill in values
cp .dev.vars.example .dev.vars  # fill in Worker secrets
pnpm dev:vinext                 # http://localhost:3000
```

The Cloudflare Vite plugin reads the local Hyperdrive connection string from the
shell or a Vite env file, not `.dev.vars`. Set
`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` in `.env.local` to
the same value as `DATABASE_URL`.

`pnpm dev` (`next dev`) still works for the Next.js toolchain.

## Checks

```bash
pnpm exec cf workers types   # after changing bindings in cloudflare.config.ts
pnpm exec tsc --noEmit
pnpm run lint                # biome lint .
pnpm test                    # node:test via tsx
pnpm run build:vinext        # production Worker build
pnpm run start:vinext        # preview the built Worker locally
pnpm test:e2e                # Playwright against pnpm dev:vinext on :3000
pnpm test:smoke              # clean-checkout install/typecheck/lint/build/test
```

## Deploy

```bash
pnpm run deploy:vinext
```

Deploys the `friday` Worker to Cloudflare Workers at
[friday.nandanvarma.com](https://friday.nandanvarma.com). Set the secrets
`AUTH_SECRET`, `GOOGLE_CREDENTIALS` and `OPENAI_API_KEY` on the Worker, and
provide `NEXT_PUBLIC_APP_URL=https://friday.nandanvarma.com` at build time.
`APP_URL`, the `HYPERDRIVE` binding, the `CHAT_RATE_LIMITER` binding and the
`ChatStream` Durable Object are declared in `cloudflare.config.ts`.

## Features

- **Easy Scheduling**: Quickly create and manage events
- **Calendar Sync**: Sync with Google Calendar
- **AI Assistant**: Smart suggestions for event times and calendar edits
- **Calendar Views**: Review your schedule by day, week, month, or agenda
