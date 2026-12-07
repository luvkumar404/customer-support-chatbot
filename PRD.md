# Product Requirements Document — Customer Support Platform

| | |
|---|---|
| **Project** | Customer Support Chatbot Platform (`customer-support-platform`) |
| **Version** | 1.0 |
| **Status** | Draft, ready for build |
| **Architecture** | Modular monolith, single repository, Next.js full-stack |

---

## 1. Overview

A multi-tenant customer support platform. Businesses embed a chat widget on their site. The widget answers customer questions using AI grounded in the business's own documents (RAG). When the AI can't help, or the customer asks, the conversation is handed to a human agent in real time. Unresolved issues become support tickets.

Next.js (App Router) is the single framework for UI and backend APIs. Two additional Node.js processes live in the same repo: a **Socket.IO server** (persistent WebSockets) and a **BullMQ worker** (background jobs). No Express.js, no microservices, no monorepo tooling.

## 2. Goals and non-goals

### Goals
- Embeddable chatbot that answers from a tenant's knowledge base with streamed responses.
- Seamless AI-to-human handoff with real-time agent/customer messaging.
- Ticketing, automatic agent assignment, and analytics for support teams.
- Strict organization-level tenant isolation and role-based access control.
- Reliable: LLM provider fallback, job retries, rate limiting.
- One-command local setup (Docker Compose) and a simple deploy to AWS EC2.

### Non-goals (v1)
- Native mobile apps.
- Voice or phone channels, email-to-ticket, WhatsApp/Slack integrations.
- Billing and subscription management.
- Kubernetes, microservices, or a monorepo.
- Fine-tuning custom models.

## 3. Users and roles

| Role | Description | Key permissions |
|---|---|---|
| **Customer** | End user chatting through the widget (anonymous) | Send messages, request human, rate conversation |
| **Agent** | Support staff in the dashboard | View/reply to assigned conversations, manage tickets |
| **Admin** | Organization admin | Everything agents can do, plus knowledge base, agents, settings, analytics |
| **Owner** | Creator of the organization | Everything, including deleting the organization |

## 4. Tech stack

| Layer | Technology |
|---|---|
| Language | TypeScript |
| Full-stack framework | Next.js (App Router) |
| UI | Tailwind CSS, shadcn/ui |
| Backend APIs | Next.js Route Handlers (REST) |
| Database | PostgreSQL |
| ORM | Prisma |
| Vector search | pgvector |
| Caching | Redis |
| Background jobs | BullMQ |
| Real-time messaging | Socket.IO |
| AI integration | Vercel AI SDK |
| AI providers | OpenAI, Gemini |
| RAG pipeline | Custom implementation |
| Authentication | Auth.js |
| Authorization | RBAC |
| Object storage | AWS S3 |
| Validation | Zod |
| API documentation | Swagger / OpenAPI |
| Logging | Pino |
| Testing | Vitest, Playwright |
| Reverse proxy | Nginx |
| Containerization | Docker, Docker Compose |
| CI/CD | GitHub Actions |
| Deployment | AWS EC2 |
| Package manager | npm |

## 5. System architecture

```
Customer Chat Widget ─┐
                      ├─► Nginx ─► Next.js Full-Stack App ─┬─► PostgreSQL + pgvector
Admin/Agent Dashboard ┘      │                              ├─► Redis
                             │                              ├─► AI Providers (OpenAI, Gemini)
                             ├─► Socket.IO Server ──────────┤─► AWS S3
                             └─ (WebSocket upgrade)         └─► BullMQ queues ─► Workers
```

### Key architecture decisions

| Decision | Approach |
|---|---|
| Repository | Single repository |
| Architecture | Modular monolith |
| Frontend and backend | Next.js |
| API style | REST |
| AI response streaming | Server-Sent Events (SSE) |
| Human agent chat | WebSockets (Socket.IO) |
| Background processing | Independent worker process |
| Tenant isolation | Organization-level (every row carries `organizationId`) |
| Deployment | Docker Compose on AWS EC2 |

> **Important:** Socket.IO and BullMQ workers run as independent Node.js processes in the same repository. Next.js serves rendering, REST APIs and business logic. The other two processes own persistent connections and background jobs. They share code from `src/server/*` and `src/lib/*`.

### Docker services

| Container | Responsibility |
|---|---|
| `app` | Next.js frontend and backend |
| `worker` | BullMQ background processing |
| `websocket` | Real-time customer-agent communication |
| `postgres` | PostgreSQL with pgvector |
| `redis` | Caching, job queues, Socket.IO adapter/pub-sub |
| `nginx` | Reverse proxy and request routing |

## 6. Project structure

```
customer-support-platform/
├── src/
│   ├── app/
│   │   ├── (auth)/            login, register
│   │   ├── (dashboard)/       overview, conversations, knowledge-base,
│   │   │                      tickets, agents, analytics, settings
│   │   ├── widget/            iframe page rendered by the embed script
│   │   ├── api/               auth, chat, organizations, conversations,
│   │   │                      messages, knowledge-base, tickets, agents, analytics
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── components/            ui/, chat/, dashboard/, widget/
│   ├── server/
│   │   ├── services/          business logic
│   │   ├── repositories/      data access (Prisma)
│   │   ├── providers/         llm/, embeddings/, storage/
│   │   ├── rag/               ingestion, chunking, embeddings, retrieval, generation
│   │   ├── queues/            BullMQ queue definitions
│   │   ├── workers/           worker entrypoint + processors
│   │   └── websocket/         Socket.IO server entrypoint
│   ├── lib/                   prisma, redis, auth, logger, s3
│   ├── hooks/  schemas/  types/  utils/
├── prisma/                    schema.prisma, migrations/
├── public/widget.js           embeddable loader script
├── tests/                     unit/, integration/, e2e/
├── nginx/nginx.conf
├── .github/workflows/ci-cd.yml
├── Dockerfile  docker-compose.yml
├── next.config.ts  tsconfig.json  package.json
├── .env.example  README.md
```

**Layering rule:** Route Handlers are thin (parse with Zod → call service → return). Services hold business logic. Repositories are the only layer that talks to Prisma. Providers wrap external systems (LLMs, embeddings, S3) behind interfaces.

## 7. Core features

1. Multi-tenant organization management
2. Embeddable customer support chatbot
3. AI-powered responses using RAG
4. PDF and document ingestion
5. Knowledge base management
6. Streaming AI responses
7. Real-time customer-agent messaging
8. Human agent handoff
9. Support ticket management
10. Automatic agent assignment
11. Customer support analytics
12. API rate limiting
13. Role-based access control
14. LLM provider fallback
15. Background job retries

## 8. Data model (Prisma, high level)

| Model | Key fields | Notes |
|---|---|---|
| `Organization` | id, name, slug, widgetKey, settings | Tenant root |
| `User` | id, email, passwordHash, name | Auth.js user |
| `Membership` | userId, organizationId, role | OWNER / ADMIN / AGENT |
| `AgentProfile` | membershipId, status, maxConcurrent | Availability for assignment |
| `KnowledgeSource` | organizationId, type, title, s3Key, status | Upload/URL/text; status: PENDING → PROCESSING → READY / FAILED |
| `Chunk` | sourceId, organizationId, content, embedding `vector(1536)`, metadata | pgvector, indexed with HNSW |
| `Customer` | organizationId, externalId, name, email | Anonymous session identity |
| `Conversation` | organizationId, customerId, status, assignedAgentId, handoffAt | AI / WAITING_HUMAN / HUMAN / CLOSED |
| `Message` | conversationId, role, content, sources, tokens | role: CUSTOMER / AI / AGENT / SYSTEM |
| `Ticket` | organizationId, conversationId, subject, status, priority, assigneeId | OPEN / PENDING / RESOLVED / CLOSED |
| `TicketEvent` | ticketId, type, actorId, payload | Audit trail |
| `UsageEvent` | organizationId, type, tokensIn, tokensOut, provider, latencyMs | Feeds analytics |

All tenant tables include `organizationId` with an index. Every repository query is scoped by it.

## 9. Functional requirements

### 9.1 Organizations, auth and RBAC
- Register/login with Auth.js (credentials; OAuth optional later).
- Creating an account creates an organization and assigns the OWNER role.
- Admins invite agents by email; invites expire.
- A central `authorize(user, action, resource)` helper enforces RBAC in services, never only in the UI.
- Tenant context is derived from the session (dashboard) or the widget key (widget), never from client-supplied IDs.

### 9.2 Knowledge base and ingestion
- Upload PDF, DOCX, TXT, MD (size cap configurable, default 20 MB) to S3 via presigned URL.
- Also add pasted text and (later) URLs.
- Upload triggers a BullMQ job: fetch from S3 → extract text → chunk → embed → store in `Chunk`.
- Chunking: ~500–800 tokens with ~10–15% overlap, preserving headings where possible.
- Status visible in the dashboard; failed jobs retry with exponential backoff and can be re-run manually.
- Deleting a source removes its chunks and S3 object.

### 9.3 RAG chat
- Query flow: embed question → vector search (top-k, filtered by `organizationId`) → optional rerank/threshold → build prompt with sources → stream answer.
- If the best match is below a similarity threshold, the bot says it doesn't know and offers a human.
- Answers cite their source documents.
- Conversation history (last N messages) is included for context.
- Prompt-injection hygiene: retrieved text is clearly delimited and treated as data.

### 9.4 Streaming and provider fallback
- `POST /api/chat` streams tokens via **SSE** using the Vercel AI SDK.
- Provider order is configurable per org (default: OpenAI → Gemini). On timeout, 5xx or rate limit, the next provider is tried before the first token is sent.
- Provider used, tokens and latency are recorded in `UsageEvent`.

### 9.5 Embeddable widget
- Org copies a one-line snippet: `<script src="https://host/widget.js" data-key="WIDGET_KEY" async></script>`.
- `widget.js` injects a launcher button and an iframe pointing to `/widget`.
- Customizable: brand colour, title, welcome message, position.
- Validates the widget key and the allowed-origins list.
- Customer session persists in a cookie/localStorage for returning visitors.

### 9.6 Human handoff and real-time messaging
- Triggers: customer clicks "Talk to a human", AI low confidence, or repeated failed answers.
- Conversation moves to `WAITING_HUMAN`, then the assignment engine picks an agent.
- Socket.IO rooms per conversation; presence and typing indicators; messages persisted before broadcast.
- Socket auth: dashboard uses the session token, the widget uses a signed short-lived customer token.
- Socket.IO uses the Redis adapter so it can scale to multiple instances later.
- Agent can return the conversation to the AI or close it.

### 9.7 Automatic agent assignment
- Eligible agents: online, below `maxConcurrent`, in the org.
- Strategy: least-loaded, tie-broken by longest idle time (round-robin fallback).
- If none are available, the conversation is queued and a ticket is created automatically.
- Reassignment when an agent goes offline.

### 9.8 Tickets
- Created manually by an agent, or automatically (no agent available / customer leaves contact info).
- Fields: subject, status, priority, assignee, linked conversation, notes.
- Filters, search, and an audit trail (`TicketEvent`).

### 9.9 Analytics
- Metrics: conversations, AI resolution rate, handoff rate, average first-response time, average resolution time, ticket volume/backlog, CSAT, token usage and cost by provider.
- Date-range filters; cached in Redis with short TTLs; heavy aggregations computed by worker jobs.

### 9.10 Rate limiting
- Redis-based sliding window.
- Limits by widget key + IP for public chat endpoints, and by user for dashboard APIs.
- Returns `429` with `Retry-After`.

### 9.11 API documentation
- OpenAPI spec generated from Zod schemas, served at `/api/docs` (Swagger UI).

## 10. Non-functional requirements

| Area | Requirement |
|---|---|
| Performance | First streamed token < 2 s p95 (excluding provider outages); dashboard pages < 1 s p95 |
| Reliability | Provider fallback; job retries (3–5 attempts, exponential backoff); dead-letter handling |
| Security | Tenant isolation on every query; Zod validation on all inputs; hashed passwords; secrets in env only; CORS and origin allow-list for widget; signed upload URLs; HTTPS only |
| Privacy | PII not written to logs; org-level data deletion |
| Observability | Structured Pino logs with request/conversation IDs; health endpoints for app, worker, websocket |
| Scalability | Stateless app; Redis adapter for sockets; workers scale horizontally |
| Maintainability | Strict TypeScript; ESLint + Prettier; layered architecture; migrations for every schema change |
| Testing | Unit (services, RAG utils), integration (API + DB), E2E (Playwright: widget chat, handoff, ingestion) |

## 11. Phased build plan

Each phase ends in something runnable and demoable. Don't start the next phase until the exit criteria pass.

### Phase 0 — Foundation
**Goal:** a running skeleton with the full local stack.

- Initialize Next.js (App Router, TypeScript, npm), Tailwind, shadcn/ui.
- Create the folder structure from section 6.
- Docker Compose with `postgres` (pgvector), `redis`, `app`; `.env.example` with Zod-validated env loader.
- Prisma setup and first migration (`CREATE EXTENSION vector`).
- `lib/logger.ts` (Pino), `lib/prisma.ts`, `lib/redis.ts`.
- ESLint, Prettier, Vitest, Playwright config.
- GitHub Actions: lint → typecheck → test on every PR.
- `/api/health` endpoint.

**Exit criteria:** `docker compose up` brings up the stack; CI is green; health endpoint returns OK with DB and Redis checks.

### Phase 1 — Auth, tenancy and RBAC
**Goal:** secure multi-tenant dashboard shell.

- Prisma models: Organization, User, Membership.
- Auth.js with register/login, session handling, protected `(dashboard)` layout.
- Organization creation on register; agent invitations.
- RBAC helper + service-layer enforcement; tenant-scoped repository base.
- Dashboard shell: sidebar, overview placeholder, agents page, settings page.
- Tests: RBAC matrix, cross-tenant access denied.

**Exit criteria:** two orgs cannot see each other's data (tested); roles gate pages and APIs.

### Phase 2 — Knowledge base and ingestion pipeline
**Goal:** documents become searchable vectors.

- S3 provider and presigned upload flow.
- `KnowledgeSource` and `Chunk` models, HNSW index.
- BullMQ queue + standalone `worker` process (and `worker` Docker service).
- RAG modules: `ingestion.ts`, `chunking.ts`, `embeddings.ts`.
- Embedding provider interface (OpenAI first).
- Knowledge base UI: upload, status, delete, re-process.
- Retries with backoff; failed state surfaced in the UI.
- Tests: chunking unit tests, ingestion integration test.

**Exit criteria:** upload a PDF → status goes to READY → chunks with embeddings exist in Postgres.

### Phase 3 — RAG chat with streaming
**Goal:** a working AI answer API.

- `retrieval.ts` (pgvector similarity, org-filtered, threshold) and `generation.ts`.
- LLM provider interface with OpenAI + Gemini via Vercel AI SDK; ordered fallback.
- `POST /api/chat` with SSE streaming; Conversation and Message persistence; source citations.
- Basic in-dashboard "test chat" page for admins.
- `UsageEvent` recording.
- Tests: retrieval relevance fixtures, fallback behavior with mocked provider failure.

**Exit criteria:** asking a question about an uploaded document streams a grounded, cited answer; killing the primary provider still produces an answer.

### Phase 4 — Embeddable widget
**Goal:** the chatbot works on a third-party site.

- `/widget` iframe page using chat components and `useChat`-style streaming.
- `public/widget.js` loader (launcher, iframe, resize/postMessage).
- Widget key, allowed origins, customer session identity.
- Widget appearance settings in the dashboard.
- Rate limiting on public endpoints (Redis sliding window).
- Playwright E2E: load a test HTML page with the snippet and chat.

**Exit criteria:** paste the snippet in a plain HTML page, chat end-to-end, rate limit returns 429 when exceeded.

### Phase 5 — Real-time handoff and agent assignment
**Goal:** humans can take over live.

- Standalone Socket.IO `websocket` process + Docker service; Redis adapter.
- Socket auth for agents (session) and customers (signed token).
- Handoff triggers; conversation state machine (AI → WAITING_HUMAN → HUMAN → CLOSED).
- Assignment engine (least-loaded, availability status).
- Dashboard Conversations inbox: live list, thread view, typing/presence, reply, return to AI, close.
- Widget switches to live human mode seamlessly.
- Tests: state machine unit tests, two-client socket integration test, E2E handoff.

**Exit criteria:** customer requests a human, an online agent is assigned and replies live; message history persists across refresh.

### Phase 6 — Tickets
**Goal:** nothing falls through the cracks.

- Ticket and TicketEvent models, services, REST APIs.
- Auto-create tickets when no agent is available or the customer leaves contact details.
- Tickets UI: list, filters, detail, status/priority/assignee changes, notes, audit trail.
- Link tickets to conversations.

**Exit criteria:** an offline-hours chat produces a ticket that an agent can work to resolution.

### Phase 7 — Analytics and API docs
**Goal:** visibility and documentation.

- Aggregation queries and worker-computed rollups; Redis caching.
- Analytics dashboard with charts and date range filters.
- CSAT prompt at conversation close.
- OpenAPI generation from Zod schemas; Swagger UI at `/api/docs`.

**Exit criteria:** dashboard metrics match seeded test data; the OpenAPI spec covers all public routes.

### Phase 8 — Hardening and deployment
**Goal:** production-ready on AWS EC2.

- Production `Dockerfile` (multi-stage) and full `docker-compose.yml` (`app`, `worker`, `websocket`, `postgres`, `redis`, `nginx`).
- `nginx.conf`: routing, WebSocket upgrade for Socket.IO, SSE-friendly buffering off, gzip, security headers, TLS.
- CD pipeline: build image → push → deploy to EC2 over SSH; run Prisma migrations on deploy.
- Backups for Postgres, log rotation, health checks and restart policies.
- Security review: tenant isolation audit, dependency audit, secrets handling, CORS.
- Load test on chat and socket paths; tune connection pools and queue concurrency.
- Complete the README: setup, architecture, env vars, deployment runbook.

**Exit criteria:** tagged release deploys from CI to EC2; full E2E suite passes against the deployed stack.

### Phase summary

| Phase | Focus | Depends on |
|---|---|---|
| 0 | Foundation and local stack | none |
| 1 | Auth, tenancy, RBAC | 0 |
| 2 | Knowledge base and ingestion | 1 |
| 3 | RAG chat and streaming | 2 |
| 4 | Embeddable widget | 3 |
| 5 | Real-time handoff and assignment | 1, 4 |
| 6 | Tickets | 5 |
| 7 | Analytics and API docs | 3, 5, 6 |
| 8 | Hardening and deployment | all |

## 12. Success metrics

- AI resolution rate (conversations closed without handoff) ≥ 60% on a well-populated knowledge base.
- Groundedness: ≥ 90% of answers on an internal eval set cite a relevant source.
- First token latency p95 < 2 s.
- Handoff pickup time (request → agent reply) median < 60 s during staffed hours.
- Zero cross-tenant data leaks in security tests.

## 13. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Hallucinated answers | Similarity threshold, "I don't know" + handoff, citations, eval set |
| Cross-tenant data leakage | Tenant-scoped repositories, mandatory `organizationId` filter, automated tests |
| LLM outage or rate limits | Provider fallback, retries, timeouts, per-org rate limits |
| Cost overruns | Usage tracking, token caps, cached embeddings, rate limiting |
| Long-lived sockets and SSE through proxy | Dedicated `websocket` process, correct Nginx config, heartbeat/reconnect logic |
| Large or malformed documents | Size limits, per-type extractors, failed state with retry and error message |
| Prompt injection via documents | Delimited context, strict system prompt, no tool execution from retrieved content |

## 14. Future enhancements

- URL crawling and sync for the knowledge base
- Email-to-ticket and other channels (Slack, WhatsApp)
- Multilingual support
- Reranking models and hybrid (keyword + vector) search
- Canned responses and macros
- SSO/SAML, audit log export
- Billing and plan limits