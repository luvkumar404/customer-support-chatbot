# Customer Support Platform

A modular Next.js application for AI and human customer support, built in the gated phases described in [PRD.md](PRD.md).

**Current scope: Phase 0 foundation.** Authentication, tenant data, knowledge ingestion, AI chat, the embed widget, sockets, workers, tickets, and analytics are upcoming phases. The setup screen reports actual infrastructure health and does not contain simulated customer data.

## Local stack

Install Docker Desktop with Linux containers, start its engine, then run:

```sh
docker compose up --build
```

Open <http://localhost:3000>. Compose starts PostgreSQL 17 with pgvector, Redis, a one-shot migration service, and the application. It supplies local development environment values without needing an `.env` file. Local database credentials are for development only. Ports bind to localhost, and named volumes preserve data between runs.

```sh
docker compose ps
docker compose logs app migrate
curl http://localhost:3000/api/health
docker compose down
```

The health endpoint returns `200` with `status: "ok"` only when the database is reachable, the vector extension is installed, and Redis responds. Otherwise it returns `503` with per-dependency status, without connection details. Responses are uncached and carry a request ID.

## Native development

Requires Node.js 22.12+ and npm. On Windows PowerShell with script execution disabled, use `npm.cmd` in place of `npm`.

```sh
cp .env.example .env
npm ci
docker compose up -d postgres redis
npm run db:deploy
npm run dev
```

On PowerShell, copy configuration with `Copy-Item .env.example .env`.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run format:check
npm run build
```

For the browser smoke test, run PostgreSQL and Redis, apply migrations, then install Chromium and run Playwright:

```sh
npx playwright install chromium
npm run test:e2e
```

Playwright starts Next.js automatically. The test requires real, healthy dependencies. GitHub Actions runs these checks against disposable pgvector and Redis services on pushes to main and pull requests.

## Configuration

| Variable                  | Purpose                                                   |
| ------------------------- | --------------------------------------------------------- |
| `DATABASE_URL`            | Required PostgreSQL connection string                     |
| `REDIS_URL`               | Required Redis connection string; `rediss://` enables TLS |
| `LOG_LEVEL`               | Pino log level, defaults to `info`                        |
| `AUTH_SECRET`, `AUTH_URL` | Reserved for Phase 1; auth is not enabled                 |

Environment validation is lazy so builds do not require live infrastructure. Runtime failures expose field names only. Never commit secrets or `.env` files.

Prisma's configuration dependency is overridden to Effect 3.22.1 to address [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw). Review this override when upgrading Prisma.

## Architecture

- `src/app`: pages and thin REST Route Handlers.
- `src/components`: shared UI and feature components; Tailwind v4 and shadcn/ui conventions.
- `src/server/services`: business logic, including dependency health orchestration.
- `src/server/repositories`: all Prisma database access.
- `src/lib`: environment, database/Redis clients, logger, UI utilities.
- `prisma`: schema and checked-in SQL migrations; the initial migration installs pgvector.
- `tests/unit`, `tests/e2e`: Vitest and Playwright.

Providers, RAG modules, queues, workers, and the Socket.IO process are reserved in the structure for their respective phases. These will remain independent Node processes in this repository; no Express server or monorepo tooling is introduced.

## Phase gate

Before Phase 1, verify `docker compose up --build`, healthy DB/Redis checks, and a passing CI run. Phase 1 will introduce Auth.js, organization registration, memberships, tenant-scoped repositories, and RBAC with cross-tenant tests. This development stack is not a production deployment; production proxying, TLS, backups, and EC2 delivery belong to Phase 8.
