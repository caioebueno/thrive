# Thrive

Monorepo for Thrive (pnpm workspaces + Turborepo).

## Layout

- `apps/thrive-api` — Fastify + Prisma API for the onboarding flow (auth, Facebook connect, business lookup, budget, setup).
- `apps/thrive-web` — Next.js (App Router) web app, empty for now. Runs on :3000, API on :3001. See Environments below for where it is deployed.
- `apps/thrive-team` — Next.js app for Thrive staff: team sign-in, the list of companies and one company's stored data. Read-only. Runs on :3002 and forwards `/api/*` to thrive-api (`API_URL`), so its session cookie is first-party. thrive-api needs `TEAM_ADMIN_EMAIL` (the one staff email that may sign in) and `TEAM_WEB_URL` (this app's address, used in sign-in links).
- `apps/thrive-site` — Next.js marketing site (home and pricing), fully static. Runs on :3003. "Log in" and "Get my ads running" go to `NEXT_PUBLIC_APP_URL` (defaults to https://app.thriveowners.com).
- `packages/recorder` — `@thriveowners/recorder`: records visits to a customer's site (events and an rrweb screen recording) into a Thrive data store. React component and plain JS. See its README.
- `apps/thrive-team` → Data stores: make a data store per customer site, get its key and install code, and watch visits.

## Getting started

Requires Node 22 (`.nvmrc`) and pnpm (`corepack enable`).

```bash
docker compose up -d                       # Postgres 16 + Redis 7
cp apps/thrive-api/.env.example apps/thrive-api/.env
pnpm install
pnpm --filter thrive-api exec prisma generate
pnpm --filter thrive-api exec prisma migrate dev
pnpm dev
```

## API access

thrive-api has two kinds of account, kept apart (see `apps/thrive-api/src/lib/access.ts`):

| Account | Who | Signs in at | Session cookie | Can reach |
| --- | --- | --- | --- | --- |
| owner | A business owner on thrive-web | `/v1/auth/*` | `thrive_session` (user id, 30 days) | Their own data: `/v1/me`, `/v1/business`, `/v1/budget`, `/v1/setup`, `/v1/facebook` |
| team | Thrive staff on thrive-team | `/v1/team/auth/*` | `thrive_team` (email, 12 hours) | `/v1/team/*` only, read-only; every company opened is logged |

A team session never opens owner routes and an owner session never opens team routes. Both sign in by emailed link; a team link can't be used to make an owner account, and the other way round.

Team members come from config, for now one admin: set `TEAM_ADMIN_EMAIL` on thrive-api. The member is checked on every request, so changing or clearing it signs the old address out at once. Each team route lists the roles it accepts (only `admin` today), so more roles or a members table can be added later without changing the routes.

### Reset data (staging only)

On staging, the team admin sees a "Staging" tag and a **Reset data** button on thrive-team's Companies page. After typing RESET it deletes every owner account and everything under it (Meta connection, business, places, crawls, budget, setup, support requests) and all sign-in links, so onboarding can be tested from scratch. The admin stays signed in.

It is controlled by `DEPLOY_ENV` on thrive-api: `staging` or `local` allow it; `production`, the default when it isn't set, hides the button and makes `POST /v1/team/admin/reset-data` answer 404. Only set `DEPLOY_ENV=staging` on a service whose database is a test one.

## Scripts

- `pnpm dev` / `pnpm build` / `pnpm test` / `pnpm lint` / `pnpm typecheck` — run through Turbo across all workspaces.

## Environments

Two environments, each fed by one branch. Work merges into `staging`; releasing to production means merging `staging` into `main`.

| | Staging (branch `staging`) | Production (branch `main`) |
| --- | --- | --- |
| Landing page (`apps/thrive-site`) | Vercel `thrive-site-staging`, https://staging.thriveowners.com | Vercel `thrive-site`, https://thriveowners.com |
| Web app (`apps/thrive-web`) | Vercel `thrive-web`, https://app.staging.thriveowners.com | Vercel `thrive-web-prod`, https://app.thriveowners.com |
| Team app (`apps/thrive-team`) | Vercel `thrive-team`, https://team.staging.thriveowners.com | Vercel `thrive-team-prod`, https://team.thriveowners.com |
| API (`apps/thrive-api`) | Railway project "Thrive", environment `production`, https://thrive-api-production-9d3b8036.up.railway.app | Railway project "Thrive", environment `prod`, https://thrive-api-prod.up.railway.app |

Railway's environment named `production` is staging for historical reasons; real production is `prod`. Each Railway environment has its own Postgres and Redis.

Per-environment variables: the web and team apps set `API_URL`/`NEXT_PUBLIC_API_URL` to their environment's API, the landing page sets `NEXT_PUBLIC_APP_URL` to its environment's web app, and thrive-api sets `WEB_URL` (also used for the Facebook callback, `WEB_URL/api/v1/facebook/callback`, which must be listed in the Meta app), `APP_URL` and `TEAM_WEB_URL`.

## Deploying thrive-api to Railway

Both API environments deploy automatically on push to their branch. To deploy an uncommitted local checkout instead, run `railway up --service thrive-api --environment <env> --ci`.

Service settings (set on Railway, not in a file):

- Root directory: `/` (repo root)
- Build: `pnpm --filter thrive-api exec prisma generate && pnpm --filter thrive-api build`
- Pre-deploy: `pnpm --filter thrive-api exec prisma migrate deploy`
- Start: `pnpm --filter thrive-api start`
- Health check: `/health`

Variables: `DATABASE_URL=${{Postgres.DATABASE_URL}}`, `REDIS_URL=${{Redis.REDIS_URL}}`, `NODE_ENV`, `SESSION_SECRET`, `TOKEN_ENC_KEY`, `APP_URL`, `WEB_URL`. Meta, Resend and Anthropic keys are optional until those features are used.
