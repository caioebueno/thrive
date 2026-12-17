# Thrive

Monorepo for Thrive (pnpm workspaces + Turborepo).

## Layout

- `apps/thrive-api` — Fastify + Prisma API for the onboarding flow (auth, Facebook connect, business lookup, budget, setup).
- `apps/thrive-web` — Next.js (App Router) web app, empty for now. Runs on :3000, API on :3001. Deployed on Vercel (project `thrive-web`, root `apps/thrive-web`) at https://thrive-web-alpha.vercel.app; pushes to `main` deploy to production, other branches get previews.
- `apps/thrive-team` — Next.js app for Thrive staff: team sign-in, the list of companies and one company's stored data. Read-only. Runs on :3002 and forwards `/api/*` to thrive-api (`API_URL`), so its session cookie is first-party. thrive-api needs `TEAM_EMAILS` (who may sign in) and `TEAM_WEB_URL` (this app's address, used in sign-in links).
- `packages/` — shared packages (none yet).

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

## Scripts

- `pnpm dev` / `pnpm build` / `pnpm test` / `pnpm lint` / `pnpm typecheck` — run through Turbo across all workspaces.

## Deploying thrive-api to Railway

Live at https://thrive-api-production-9d3b8036.up.railway.app (Railway project "Thrive", service `thrive-api`, alongside Postgres and Redis). The service is connected to GitHub `caioebueno/thrive`, so every push to `main` deploys automatically. To deploy an uncommitted local checkout instead, run `railway up --service thrive-api --ci`.

Service settings (set on Railway, not in a file):

- Root directory: `/` (repo root)
- Build: `pnpm --filter thrive-api exec prisma generate && pnpm --filter thrive-api build`
- Pre-deploy: `pnpm --filter thrive-api exec prisma migrate deploy`
- Start: `pnpm --filter thrive-api start`
- Health check: `/health`

Variables: `DATABASE_URL=${{Postgres.DATABASE_URL}}`, `REDIS_URL=${{Redis.REDIS_URL}}`, `NODE_ENV`, `SESSION_SECRET`, `TOKEN_ENC_KEY`, `APP_URL`, `WEB_URL`. Meta, Resend and Anthropic keys are optional until those features are used.
