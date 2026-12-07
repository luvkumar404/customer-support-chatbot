# Customer Support Platform

A modular Next.js application for AI and human customer support, built in the gated phases described in [PRD.md](PRD.md).

**Current scope: Phases 0 and 1.** The app supports Auth.js credentials sessions, registration with an owner organization, a protected dashboard, team invitations, role management, organization switching, and workspace settings. Knowledge ingestion, AI chat, the embed widget, sockets, workers, tickets, and analytics are upcoming phases.

## Local stack

Install Docker Desktop with Linux containers and start its engine. Copy `.env.example` to `.env` and set a unique `AUTH_SECRET` before the first run:

```sh
cp .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Paste the generated value into `AUTH_SECRET` in `.env`, then start the stack:

```sh
docker compose up --build
```

Open <http://localhost:3000> and create a workspace. Compose starts PostgreSQL 17 with pgvector, Redis, a one-shot migration service, and the application. Database credentials are for development only. Ports bind to localhost, and named volumes preserve data between runs. `/setup` retains the infrastructure status page; `/api/health` remains public for health monitoring.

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
# Set AUTH_SECRET using the generation command above.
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
npm run test:integration
npm run format:check
npm run build
```

For the browser tests, run PostgreSQL and Redis, apply migrations, then build, install Chromium, and run Playwright:

```sh
npm run build
npx playwright install chromium
npm run test:e2e
```

Playwright starts the production build on port 3100, separate from the normal app on port 3000. It tests signup/login/logout, settings, cross-tenant API access, invitations, role changes without reauthentication, member removal, and organization switching. Integration and browser tests create uniquely named fixtures and delete only their own fixtures. SMTP is disabled for tests. GitHub Actions runs these checks against disposable pgvector and Redis services on pushes to main and pull requests.

## Configuration

| Variable       | Purpose                                                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------- |
| `DATABASE_URL` | Required PostgreSQL connection string                                                                |
| `REDIS_URL`    | Required Redis connection string; `rediss://` enables TLS                                            |
| `LOG_LEVEL`    | Pino log level, defaults to `info`                                                                   |
| `AUTH_SECRET`  | Required; unique secret of at least 32 characters for Auth.js sessions                               |
| `AUTH_URL`     | Public app URL, used by Auth.js and invitation links; defaults to `http://localhost:3000` in Compose |
| `SMTP_URL`     | Optional SMTP connection URL, e.g. `smtps://user:password@mail.example.com:465`                      |
| `EMAIL_FROM`   | Sender email address, required when SMTP is configured                                               |

Environment validation is lazy so builds do not require live infrastructure. Runtime failures expose field names only. Never commit secrets or `.env` files.

Prisma's configuration dependency is overridden to Effect 3.22.1 to address [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw). Review this override when upgrading Prisma.

Auth.js's optional Nodemailer peer is aligned with the app's patched Nodemailer 10 transport through overrides. Credentials authentication does not use Auth.js's email provider. Review these overrides when upgrading Auth.js.

## Accounts, roles, and invitations

Registering creates a user, organization, and OWNER membership in one transaction. Passwords use bcrypt with cost 12; registration requires 12–72 characters and rejects inputs over 72 UTF-8 bytes to prevent silent truncation. Auth.js manages encrypted, HTTP-only JWT cookies with an eight-hour session lifetime. Sign-in attempts are limited by a hashed account identifier in Redis (20 attempts per 15 minutes).

Tenant context comes from the authenticated session. The server re-reads the selected membership on each protected request, including its current role. Removing a member or changing their role takes effect on the next request. Resource queries include a mandatory organization filter. A submitted organization ID cannot override it. Session updates can select only an organization the current user belongs to; role fields from the client are ignored.

| Permission                                   | Owner | Admin | Agent |
| -------------------------------------------- | ----- | ----- | ----- |
| View workspace overview                      | Yes   | Yes   | Yes   |
| View team, invite agents, revoke invitations | Yes   | Yes   | No    |
| Update organization settings                 | Yes   | Yes   | No    |
| Change agent/admin roles                     | Yes   | No    | No    |
| Remove agents                                | Yes   | Yes   | No    |
| Remove admins                                | Yes   | No    | No    |

The owner's membership cannot be removed or demoted. Organization deletion is reserved in the permission model and has no public endpoint in this phase.

Use **Team → Create invitation** to invite a teammate. With SMTP configured, the app sends an email. Otherwise it explicitly provides a copyable link for local development; failed delivery also leaves a usable link. Links expire after seven days, are stored only as SHA-256 hashes, and can be revoked. Reissuing an invitation revokes earlier pending links for that address. New invitees create an agent account without a separate organization. Existing users sign in with the invited email and open the link to join, then can switch workspaces from the sidebar. Acceptance is atomic and single-use.

## Phase 1 API

All application mutations require a matching `Origin` header and JSON input where a body is needed. Auth.js handles CSRF protection on its own auth endpoints. APIs return uncached responses and a request ID; invalid inputs, unauthenticated requests, forbidden actions, and unknown tenant resources return 400, 401, 403, and 404 respectively.

| Route                            | Methods       | Purpose                                                |
| -------------------------------- | ------------- | ------------------------------------------------------ |
| `/api/auth/[...nextauth]`        | GET, POST     | Auth.js credentials, sessions, sign-out, CSRF          |
| `/api/auth/register`             | POST          | Create account and owner organization                  |
| `/api/organizations/current`     | GET, PATCH    | Read active organization; owner/admin update           |
| `/api/organizations/switch`      | POST          | Select an existing membership                          |
| `/api/agents`                    | GET           | Owner/admin team list                                  |
| `/api/agents/:membershipId`      | PATCH, DELETE | Change role or remove a scoped member                  |
| `/api/invitations`               | GET, POST     | List or create invitations for the active organization |
| `/api/invitations/:invitationId` | DELETE        | Revoke an invitation                                   |
| `/api/invitations/accept`        | POST          | Accept a token as an existing or new user              |

## Architecture

- `src/app`: pages and thin REST Route Handlers.
- `src/components`: shared UI and feature components; Tailwind v4 and shadcn/ui conventions.
- `src/server/services`: business logic, including dependency health orchestration.
- `src/server/repositories`: all Prisma database access.
- `src/lib`: environment, database/Redis clients, logger, UI utilities.
- `prisma`: schema and checked-in SQL migrations; the initial migration installs pgvector.
- `tests/unit`, `tests/integration`, `tests/e2e`: Vitest and Playwright.

Providers, RAG modules, queues, workers, and the Socket.IO process are reserved in the structure for their respective phases. These will remain independent Node processes in this repository; no Express server or monorepo tooling is introduced.

## Phase gate

Before Phase 2, require passing RBAC, cross-tenant database/API tests, and the browser suite. Phase 2 introduces knowledge ingestion and background processing. This development stack is not a production deployment; account recovery, email ownership verification for self-registered owners, production proxying, TLS, backups, and EC2 delivery remain future work.
