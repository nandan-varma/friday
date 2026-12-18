# Friday

A calendar app for busy people: Google Calendar sync, an AI assistant that can read and edit your schedule, and a focused day/week/month/agenda view.

## Stack

- [vinext](https://vinext.dev) (Next.js 16 App Router running on Vite) deployed as a Cloudflare Worker
- [Better Auth](https://www.better-auth.com) (email/password, passkeys, Google OAuth) with Drizzle ORM on Cloudflare D1
- AI SDK v7 (`ToolLoopAgent` + OpenAI) with per-chat resumable streams in a Durable Object
- Cloudflare Workers Rate Limiting binding for chat rate limits
- Tailwind CSS v4, shadcn/ui, Base UI

## Development

```bash
pnpm install
cp .env.example .env.local      # fill in values
cp .dev.vars.example .dev.vars  # fill in Worker secrets
pnpm dev                        # http://localhost:3000
```

Local development uses a local D1 database managed by the Cloudflare Vite plugin.
The schema is defined in `db/schema` and the baseline migration lives in
`drizzle/`.


## Checks

```bash
pnpm exec cf workers types   # after changing bindings in cloudflare.config.ts
pnpm exec tsc --noEmit
pnpm run lint                # biome lint .
pnpm test                    # node:test via tsx
pnpm run build               # production Worker build
pnpm run start               # preview the built Worker locally
pnpm test:e2e                # Playwright against pnpm dev on :3000
pnpm test:smoke              # clean-checkout install/typecheck/lint/build/test
```

## Deploy

```bash
pnpm run deploy
```

Deploys the `friday` Worker to Cloudflare Workers at
[friday.nandanvarma.com](https://friday.nandanvarma.com). Set the secrets
`AUTH_SECRET`, `GOOGLE_CREDENTIALS` and `OPENAI_API_KEY` on the Worker, and
provide `NEXT_PUBLIC_APP_URL=https://friday.nandanvarma.com` at build time.
`APP_URL`, the `DB` D1 binding, the `CHAT_RATE_LIMITER` binding and the
`ChatStream` Durable Object are declared in `cloudflare.config.ts`. Apply
migrations to the remote D1 database with
`pnpm exec cf d1 migrations apply <database-id> --dir drizzle`.

## Features

- **Easy Scheduling**: Quickly create and manage events
- **Calendar Sync**: Sync with Google Calendar
- **AI Assistant**: Smart suggestions for event times and calendar edits
- **Calendar Views**: Review your schedule by day, week, month, or agenda
