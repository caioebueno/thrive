# Thrive

Monorepo for Thrive (pnpm workspaces + Turborepo).

## Layout

- `apps/thrive-api` — Fastify + Prisma API for the onboarding flow (auth, Facebook connect, business lookup, budget, setup).
- `apps/thrive-web` — Next.js (App Router) web app, empty for now. Runs on :3000, API on :3001.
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
