# Customer Support Platform

Customer Support Platform (Relay) is a Next.js application for AI and human support. It combines a website widget, knowledge-backed chat, live agent handoff, tickets, and workspace analytics.

[Local setup](#local-stack) · [Checks](#checks) · [Configuration](#configuration) · [EC2 deployment](#phase-8-deployment) · [Product requirements](PRD.md)

The Phase 8 stack has passed local verification. A tagged EC2 release and its live checks are still pending.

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

Set `OPENAI_API_KEY` in `.env` for live document embeddings, then open <http://localhost:3000> and create a workspace. Compose starts the app, worker, Socket.IO server, PostgreSQL with pgvector, Redis, and RustFS for local object storage. Setup jobs apply migrations and create the local bucket. Published ports bind to localhost, and named volumes preserve data. Open `/setup` for infrastructure status or `/api/docs` for Swagger UI.

The local storage API is at port 9000 and its console is at <http://localhost:9001>. Native app/worker code uses `S3_ENDPOINT`; upload URLs use `S3_PUBLIC_ENDPOINT`, which must be reachable from the browser. Changing `.env` requires recreating app and worker containers: `docker compose up -d app worker`. Without an OpenAI key, the dashboard displays a configuration notice and processing fails with a message explaining how to configure it; no synthetic embeddings are used in the application.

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
docker compose up -d postgres redis storage
npm run db:deploy
npm run storage:init
npm run dev
```

On PowerShell, copy configuration with `Copy-Item .env.example .env`.

Run `npm run worker` in a second terminal for background processing and `npm run websocket` in a third terminal for live messaging. Worker health is at `http://localhost:3002/health`; Socket.IO health is at `http://localhost:3001/health`. Both processes shut down on SIGTERM/SIGINT. Compose starts its own `websocket` service. The local storage initialization command is restricted to local endpoints; it is not an AWS bucket provisioning command.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run format:check
npm run build
```

For native browser tests, start the local dependencies, initialize object storage, build the app, and install Chromium:

```sh
docker compose up -d postgres redis storage
npm run storage:init
npm run build
npx playwright install chromium
npm run test:e2e -- --workers=1
```

Playwright starts the production build on port 3100, an independent worker, and isolated HTTP embedding and LLM fixtures. It covers authentication, invitations, role changes, tenant isolation, PDF upload → READY, reprocessing, failures, pasted text, deletion, and chat streaming with citations, Gemini fallback, saved history, and access controls. Integration tests use real S3-compatible storage, Redis/BullMQ, and PostgreSQL, with embedding and LLM HTTP providers replaced. SMTP is disabled and no automated test sends data to OpenAI or Google. Integration and browser harnesses use explicit test-only authentication secrets.

Integration and browser test commands automatically create and migrate a separate local database with an `_test` suffix. Set `TEST_DATABASE_URL` explicitly for remote test servers; it must differ from the application database. This isolates the background outbox from live workspace documents. Fixtures have unique IDs and cleanup removes only their own data and objects. Run integration and browser suites sequentially. GitHub Actions provisions disposable database, Redis, and storage services.

To verify the actual provider, start the normal worker with a real OpenAI key and run `npm run verify:ingestion`. This opt-in command uploads one synthetic PDF to the application database, waits for READY, checks stored vectors, and removes its temporary organization and objects. It uses the configured provider and may incur a small embedding charge.

## Configuration

| Variable       | Purpose                                                                         |
| -------------- | ------------------------------------------------------------------------------- |
| `DATABASE_URL` | Required PostgreSQL connection string                                           |
| `REDIS_URL`    | Required Redis connection string; `rediss://` enables TLS                       |
| `LOG_LEVEL`    | Pino log level, defaults to `info`                                              |
| `AUTH_SECRET`  | Required; unique secret of at least 32 characters for Auth.js sessions          |
| `AUTH_URL`     | Canonical app URL for Auth.js, invitation links, and mutation origin checks     |
| `SMTP_URL`     | Optional SMTP connection URL, e.g. `smtps://user:password@mail.example.com:465` |
| `EMAIL_FROM`   | Sender email address, required when SMTP is configured                          |
| `DB_POOL_MAX`  | Maximum PostgreSQL connections per process, defaults to 8                       |

Environment validation is lazy so builds do not require live infrastructure. Runtime failures expose field names only. Never commit secrets or `.env` files.

Knowledge configuration is validated separately at runtime:

| Variable                                                          | Purpose                                                                                             |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `S3_BUCKET`, `S3_REGION`                                          | Knowledge bucket and AWS region                                                                     |
| `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT`                               | Internal and browser-facing S3-compatible URLs; omit both for AWS S3                                |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN` | Optional explicit credentials; otherwise use the AWS credential chain/IAM role                      |
| `OPENAI_API_KEY`                                                  | Required for live embeddings                                                                        |
| `OPENAI_BASE_URL`                                                 | Defaults to `https://api.openai.com/v1`; test endpoints are only configured in test processes       |
| `EMBEDDING_MODEL`                                                 | `text-embedding-3-small` (default) or `text-embedding-3-large`, always requested at 1536 dimensions |
| `MAX_UPLOAD_MB`                                                   | Upload cap, default 20 MB                                                                           |
| `MAX_SOURCE_CHUNKS`                                               | Processing cap, default 1000 passages per source                                                    |
| `WORKER_CONCURRENCY`, `WORKER_PORT`                               | Defaults: 2 jobs, health port 3002                                                                  |
| `QUEUE_PREFIX`                                                    | Redis namespace; defaults to `relay`; tests use isolated namespaces                                 |
| `TEST_DATABASE_URL`                                               | Optional isolated database for integration/browser tests                                            |

The Compose storage settings target the local RustFS service. For AWS deployment, use the dedicated production Compose file and configure the bucket and region as described below. Configure bucket CORS for the application origin, `PUT`, and the `content-type` and `x-amz-checksum-sha256` headers. Keep the bucket private and configure a one-day lifecycle expiration on `uploads/` for abandoned/replayed staging uploads. The server needs bucket health access and object read/write/delete access to its knowledge and staging prefixes. Application secrets are runtime environment values and are not baked into images.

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
| Manage knowledge sources                     | Yes   | Yes   | No    |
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

## Knowledge ingestion

Use **Knowledge base** to upload PDF, DOCX, UTF-8 TXT/MD, or paste text. Uploads go directly to storage using a five-minute presigned PUT URL. The object key, content type, byte count, and SHA-256 checksum are signed. Completion verifies size/type and copies the staging object into a final key before scheduling ingestion; the browser can never overwrite the final object using its upload URL.

The worker fetches the object, validates and extracts text, creates roughly 650-token passages with 85-token overlap, calls the embedding provider in batches, and atomically writes chunks plus READY status. Markdown headings are preserved in passage context. PDF extraction supports up to 500 pages; scanned/image-only PDFs require OCR first. DOCX archives are checked for encryption, entry count, and decompression limits before extraction. Pasted text is capped at 100,000 characters; extracted content and chunk counts are bounded before sending to the provider.

Temporary failures retry up to four times with exponential backoff. Invalid/password-protected documents and credential/configuration errors fail without pointless retries. Errors shown in the UI are sanitized; neither document text nor provider response bodies enter logs. Failed jobs remain in BullMQ for diagnosis, and admins can re-process sources manually.

PostgreSQL source rows also act as a durable dispatch outbox, reconciled every five seconds. Redis outages do not lose completed uploads. Each job carries an organization, source ID, and generation; row locks and generation checks prevent stale workers from publishing after reprocessing or deletion. Duplicate completion is idempotent. Deletion removes chunks immediately, then a retried background job removes both storage objects and the source row. Incomplete uploads expire after one day. HNSW's cosine index is maintained in SQL migration `20261207020000_knowledge_ingestion` because Prisma does not model this vector index.

| Knowledge API                             | Method    | Purpose                                              |
| ----------------------------------------- | --------- | ---------------------------------------------------- |
| `/api/knowledge-base`                     | GET, POST | List sources and limits; create a pasted-text source |
| `/api/knowledge-base/uploads`             | POST      | Create an upload slot and return its signed URL      |
| `/api/knowledge-base/:sourceId/complete`  | POST      | Verify an upload and queue ingestion                 |
| `/api/knowledge-base/:sourceId/reprocess` | POST      | Re-process a ready/failed source                     |
| `/api/knowledge-base/:sourceId`           | DELETE    | Remove passages and queue object cleanup             |

Knowledge APIs and pages require OWNER or ADMIN. Tenant IDs and object keys are always derived on the server. Unknown resources in another tenant return 404. The UI shows the latest 200 sources and refreshes their status while the page is open.

## RAG chat

Apply migrations with `npm run db:deploy`, start the app and worker, then open **Test chat** as an owner or admin. Add a knowledge source and wait for READY before asking a question. Set `OPENAI_API_KEY` for query embeddings and OpenAI generation; set `GOOGLE_GENERATIVE_AI_API_KEY` to enable Gemini fallback. Restart native processes after configuration changes. For Compose, rebuild the app for code changes and recreate it for configuration changes. No synthetic AI responses or embeddings are used outside test processes.

The server embeds the question with recent question context, searches only the active workspace's current READY passages using cosine similarity, and excludes incompatible embedding models and deleted/reprocessing sources. Retrieval ranks the complete tenant/model subset for accurate top-k results; this exact pgvector search favors correctness for current workspace sizes over approximate HNSW acceleration. If no passage meets the threshold, the assistant offers human support without calling an LLM. Widget conversations automatically request a handoff; admin test chat remains an isolated AI preview.

Generation uses the Vercel AI SDK with delimited, untrusted reference data and the last 12 persisted messages. Answers cite passage numbers like `[1]`; expandable source excerpts let admins inspect the evidence. Citations stored with the answer are restricted to retrieved passages referenced by number. Prompt hygiene and similarity thresholds reduce hallucinations but do not establish factual correctness; evaluate answers against your documents before exposing a public widget.

The default provider order is OpenAI → Gemini. Admins can save an order per workspace in Test chat. Timeouts, connectivity failures, rate limits, 5xx responses, empty streams, and unconfigured providers can advance to the next provider before the first text token. Credential rejection and malformed requests fail without fallback. After text begins, a failure ends the answer instead of mixing providers. Each provider has a first-token timeout and a 60-second total limit; output and question lengths are bounded. An OpenAI generation outage can fall back to Gemini, but an outage of OpenAI **embeddings** still prevents document search.

Completed question/answer pairs and their successful provider/model, token counts (nullable when unreported), and total latency are saved atomically. Below-threshold responses record provider `none` with no token usage. Cancelled or failed answers are discarded, so partial text never becomes future history. Usage records cover completed answers; failed or cancelled provider calls can still incur costs that these records do not include. A per-conversation lease prevents overlapping turns and expires after crashes. Test conversations are private to their creator inside the workspace; role changes apply on the next request. The page lists the latest 20 conversations and loads up to 100 messages per thread.

| Variable                        | Default                  | Purpose                                                             |
| ------------------------------- | ------------------------ | ------------------------------------------------------------------- |
| `OPENAI_CHAT_MODEL`             | `gpt-4.1-mini`           | OpenAI chat model; override for your account                        |
| `GOOGLE_GENERATIVE_AI_API_KEY`  | unset                    | Gemini API key                                                      |
| `GOOGLE_GENERATIVE_AI_BASE_URL` | Google's v1beta endpoint | Optional Gemini endpoint override                                   |
| `GEMINI_CHAT_MODEL`             | `gemini-3.8-flash`       | Gemini model; override for your account                             |
| `CHAT_PROVIDER_ORDER`           | `openai,gemini`          | Default order when the organization has no saved setting            |
| `CHAT_PROVIDER_TIMEOUT_MS`      | `10000`                  | First-text timeout per provider                                     |
| `CHAT_MAX_OUTPUT_TOKENS`        | `1024`                   | Maximum answer tokens (64–2048)                                     |
| `RAG_SIMILARITY_THRESHOLD`      | `0.4`                    | Minimum cosine similarity, from 0 to 1; tune against your documents |
| `RAG_TOP_K`                     | `6`                      | Maximum retrieved passages (1–8)                                    |

| Chat API                     | Method     | Purpose                                                                 |
| ---------------------------- | ---------- | ----------------------------------------------------------------------- |
| `/api/chat`                  | POST       | `{ question, conversationId? }`; admin/session-authenticated SSE answer |
| `/api/chat`                  | GET        | List the creator's recent conversations                                 |
| `/api/chat?conversationId=…` | GET        | Read a scoped conversation and persisted messages                       |
| `/api/chat/settings`         | GET, PATCH | Read or save `{ providerOrder: ["openai", "gemini"] }`                  |

POST emits JSON `data:` frames with `type: "meta"` (conversation ID and retrieved sources), `"delta"` (text), and `"done"` (persisted message ID, actual citations, provider, human-support suggestion). Treat `done` as the only successful completion. Streaming failures emit a sanitized `error` event; request validation/auth failures return normal JSON errors before SSE starts. Disconnects cancel generation and release the turn. These dashboard chat endpoints enforce same-origin mutations and OWNER/ADMIN access. The widget uses separate public endpoints and customer authentication.

## Website widget

Apply migrations, restart the app, and open **Website widget** in the dashboard as an owner or admin. Set a title, welcome message, brand color, and launcher position. Add exact allowed origins, enable the widget, and save. Origins include scheme and port, for example `https://example.com` or `http://localhost:8080`, with no path, trailing slash, or wildcard. HTTP is supported only on loopback hosts. New workspaces start with the widget disabled and an empty allowlist.

Copy the generated snippet into a plain HTML page before `</body>`:

```html
<script
  src="https://YOUR_APP_HOST/widget.js"
  data-key="YOUR_WIDGET_KEY"
  async
></script>
```

For local testing, serve that HTML file with `python -m http.server 8080`, allow `http://localhost:8080`, and visit it using that exact hostname and port. Set `AUTH_URL` to the app's browser-facing origin so the generated snippet uses a reachable address. With Compose, rebuild the app after code changes; recreate it after environment changes. Configure OpenAI embeddings and at least one generation provider, and wait for your knowledge source to be READY before asking a question.

`public/widget.js` creates an isolated launcher and a responsive `/widget` iframe. The loader supports close/Escape, focus return, bounded resize messages, and left/right placement. It checks both the sender origin and iframe window on messages; the iframe checks the parent window and exact origin. Tokens are sent only through exact-target `postMessage`, never URLs. `/widget` sends an HTTP CSP `frame-ancestors` directive bound to the requested parent origin, while the page validates the widget key, enabled state, and stored origin allowlist before rendering chat.

The host page stores a signed customer token and current conversation ID in localStorage under a key scoped to the app origin and widget key. This avoids third-party cookies and keeps returning visitors' history. If storage is unavailable, the chat works for that page visit. Tokens expire after 30 days and are renewed when the widget reconnects. Expired, deleted, or invalid sessions explicitly start over without carrying a previous conversation ID. Widget keys are public identifiers, not secrets; origin allowlists protect browser embedding rather than authenticate arbitrary non-browser callers.

Customers are distinct from dashboard users. Each conversation has exactly one creator type, enforced by a database constraint; customer foreign keys include the organization ID. Public requests validate the signature, current widget configuration, customer, and origin binding. Customers cannot read another customer's conversations, dashboard test chats, or another organization's history. Disabling the widget or removing an origin invalidates existing sessions on their next request. The widget shows cited document titles; raw retrieved passages are reserved for admin test chat and are omitted from public SSE and history responses. Documents still inform generated answers, so upload only knowledge intended to support customers.

All widget fetches run from the app's iframe with dashboard cookies omitted. No public endpoint enables credentialed cross-origin CORS. Session creation validates the parent origin and is rate limited; chat and history require a signed bearer token. Redis sorted sets and an atomic Lua script enforce sliding windows by widget key plus IP and by customer. Limits are enforced before retrieval/provider calls. Exhaustion returns JSON `429` with `Retry-After`; a Redis outage fails closed with `503`.

| Variable                     | Default        | Purpose                                                                             |
| ---------------------------- | -------------- | ----------------------------------------------------------------------------------- |
| `WIDGET_CHAT_LIMIT`          | `20`           | Chat requests per window for each widget/IP and customer bucket                     |
| `WIDGET_SESSION_LIMIT`       | `30`           | Session requests per window by IP and widget/IP                                     |
| `WIDGET_READ_LIMIT`          | `60`           | History requests per window for each widget/IP and customer bucket                  |
| `WIDGET_RATE_WINDOW_SECONDS` | `60`           | Sliding-window duration                                                             |
| `WIDGET_RATE_PREFIX`         | `relay-widget` | Redis namespace; tests use isolated prefixes                                        |
| `WIDGET_TRUST_PROXY`         | `false`        | Trust the first `X-Forwarded-For` address only behind an ingress that overwrites it |

Next.js Route Handlers do not expose a reliable direct peer address. With proxy trust disabled, requests conservatively share the `direct` IP bucket within a widget, and session creation also has a shared IP budget. Enable proxy trust only when your ingress strips client-supplied forwarding headers and writes the true client IP; otherwise keep the conservative default. Per-customer limits apply in both modes.

| Widget API             | Method     | Purpose                                                              |
| ---------------------- | ---------- | -------------------------------------------------------------------- |
| `/api/widget/settings` | GET, PATCH | Session-authenticated owner/admin configuration and public embed key |
| `/api/widget/session`  | POST       | `{ key, parentOrigin, token? }`; create or resume a scoped customer  |
| `/api/widget/chat`     | POST       | Bearer token plus `{ question, conversationId? }`; SSE answer        |
| `/api/widget/history`  | POST       | Bearer token plus `{ conversationId }`; scoped persisted messages    |

The browser suite serves an actual plain HTML host on port 3200, loads the public script across origins, chats through the iframe, checks appearance and session persistence after reload, verifies denied origins, and asserts `429` plus `Retry-After`. It also starts the Socket.IO process on port 3101 and verifies customer/agent handoff. All automated AI calls use local HTTP fixtures. Live provider quality and latency remain manual checks with configured API keys.

## Live handoff and conversations

Apply migrations, start the app and `npm run websocket`, then open **Conversations** (`/dashboard/conversations`) as any workspace member. Set availability to Online, choose a maximum concurrent load, and save. Availability is opt-in and defaults to Offline. Open the widget on an allowed website and click **Talk to a human**. Human handoff works without an AI provider key. The assigned agent can read the thread, reply, return it to AI, or close it; customers can start a new conversation after closing.

The widget requests a handoff on an explicit customer action, a completed AI answer with no relevant citation, or two failed answers in an existing thread. The state flow is `AI → WAITING_HUMAN → HUMAN → AI/CLOSED`. Assignment selects connected, online members below capacity, preferring the least loaded and then the longest idle. Membership ID breaks exact ties deterministically. A workspace row lock serializes assignment and state transitions, so simultaneous requests cannot oversubscribe an agent. Reducing capacity stops further assignments until the current load falls below the new maximum; it does not interrupt existing conversations.

Agent connections have separate database leases per tab, refreshed every ten seconds. Closing one tab does not take an agent offline while another connection remains active. Disconnects have a five-second reconnect grace period; hard process failures expire within 45 seconds of the last heartbeat. A reconciliation loop runs every five seconds to requeue conversations whose agent is unavailable and assign waiting customers when capacity opens. Explicit Offline availability takes effect immediately. Removing a membership clears assignments through a tenant-scoped foreign key, and reconciliation preserves/reassigns the conversation and its messages.

If no agent is eligible, the conversation stays queued and exactly one durable `Ticket` record is created for it. Customers can leave messages while waiting. Until an agent takes manual control of the ticket, assignment marks it pending and assigns the same member, requeueing returns it to open/unassigned, and closing the conversation resolves it. These changes are audited. Manual status or assignee changes stop this automation, so reconciliation cannot overwrite an agent's ticket decisions.

Socket.IO runs as an independent Node HTTP process, without Express. Dashboard connections use the encrypted Auth.js session cookie. Customers exchange their existing widget session for a separate signed socket token valid for at most five minutes. Customer socket tokens cannot be replaced by long-lived widget tokens. Clients renew customer credentials before expiry; the server checks expiry, current membership or widget configuration, and conversation ownership for each command and periodically on idle connections. Use the canonical `AUTH_URL` in the browser. `SOCKET_PUBLIC_URL` must use the same hostname for dashboard cookies, and both processes must share `AUTH_SECRET`, database, and Redis configuration. The socket handshake accepts only the app's exact origin; third-party hosts connect through the app's iframe.

The Redis adapter routes rooms across Socket.IO instances. Conversation rooms include the tenant ID, and only a validated join may subscribe to one. Agents see customer conversations in their workspace; admin test chats remain private to their creators. Replies and system transitions are committed before notification. Every live message has a client-generated UUID, so retrying an acknowledged/uncertain write with the same identity and content does not duplicate it. Only the assigned agent can reply, return to AI, or close a human conversation. Owners/admins can also close an unassigned queued request.

Database outbox records contain conversation IDs and are written in the same transaction as messages and state changes. Socket servers dispatch notifications after commit and prune published records after a day. Notifications can be duplicated or missed during network failures; clients reload authorized snapshots on reconnect and poll every five seconds. Notifications carry IDs rather than message text, so removed members cannot retrieve new messages through an old room subscription. Redis Pub/Sub is not a durable message transport: PostgreSQL is the source of truth. Widget live replies have an HTTP fallback and retain their idempotency key across retries. Agent replies require an active socket connection. Widget and live message limits are enforced before writes; typing indicators expire after three seconds in the UI. AI turns invalidated by handoff cannot publish a late answer into a human conversation.

| Variable              | Default                 | Purpose                                                                         |
| --------------------- | ----------------------- | ------------------------------------------------------------------------------- |
| `SOCKET_PORT`         | `3001`                  | Socket.IO and health HTTP port                                                  |
| `SOCKET_HOST`         | `127.0.0.1`             | Native listener; Compose uses `0.0.0.0` inside the container                    |
| `SOCKET_PUBLIC_URL`   | `http://localhost:3001` | Browser-visible endpoint; runtime configuration, not a build-time public secret |
| `SOCKET_REDIS_PREFIX` | `relay-live`            | Shared adapter namespace for instances serving the same application             |

The [Phase 8 deployment](#phase-8-deployment) shares one HTTPS origin for the app and live WebSocket connections. Redis stays on private infrastructure. Native `/health` checks PostgreSQL and Redis adapter connectivity. Compose includes health checks and restart policies for the websocket process.

| API                      | Method     | Purpose                                                                      |
| ------------------------ | ---------- | ---------------------------------------------------------------------------- |
| `/api/conversations`     | GET        | Current workspace's latest 200 customer conversations and own availability   |
| `/api/conversations/:id` | GET, PATCH | Read up to 100 latest messages; assigned agent returns to AI or closes       |
| `/api/widget/handoff`    | POST       | Existing customer token and `{ conversationId? }`; request an agent          |
| `/api/widget/realtime`   | POST       | Exchange the widget token for a short-lived socket credential and endpoint   |
| `/api/widget/messages`   | POST       | Idempotent HTTP fallback for customer messages while queued or in human mode |

Socket commands acknowledge `{ ok, data }` or `{ ok: false, error, status }`. Commands are `inbox:get`, `availability:set`, `conversation:join`, `conversation:leave`, `message:send`, `conversation:transition`, and `typing:set`. Message input is `{ conversationId, clientMessageId, content }`; transition input adds `action: "return_ai" | "close"`. Notifications are `conversation:changed` and ephemeral `typing`. Socket payloads are capped at 16 KB; message content is capped at 2,000 characters, capacity at 20, and abusive per-connection event bursts are rejected. Customer messages share the widget chat budget; agent messages use a per-membership budget based on `WIDGET_READ_LIMIT`.

Integration tests run two actual Socket.IO servers and clients against real Redis/PostgreSQL, checking cross-instance typing, scoped joins, duplicate-message protection, assignment races, offline/multiple-tab behavior, membership removal, stale AI prevention, and automatic tickets. The browser suite covers handoff from the embedded widget to an online agent, live replies, typing, reload persistence, return to AI, close, and offline queueing.

`engine.io-client`'s `ws` dependency is overridden to the patched 8.23.x line to address GHSA-37g9-w4hg-h9qr. Review the override when upgrading Socket.IO.

## Tickets and follow-ups

Apply migrations and restart/rebuild the app, then open **Tickets** (`/dashboard/tickets`). Owners, admins, and agents can create tickets, search subjects/IDs/contact details/notes, filter by status, priority, and assignee, and work a ticket to resolution. Lists default to 25 rows, with server pagination capped at 100 rows per page. Assignee choices contain only members of the active workspace and expose names/IDs rather than team email addresses.

Tickets have a subject, `OPEN / PENDING / RESOLVED / CLOSED` status, `LOW / NORMAL / HIGH / URGENT` priority, optional assignee, and optional linked customer conversation. New manual tickets can include an initial internal note. **Create ticket/Open ticket** in the conversations inbox links the two workspaces. Ticket detail shows saved contact information, conversation context, notes, and activity; **Open in inbox** selects the linked conversation. Standalone manual tickets do not require a conversation. Each conversation can have at most one ticket.

Offline handoffs create tickets automatically. In the widget, **Leave contact details** opens a follow-up form for a name, email, and optional message. Submitting it creates a ticket and conversation if needed, or adds the request to the customer's existing conversation ticket. Contact submissions belong to the authenticated customer and validated widget origin; a supplied conversation ID cannot select another customer or tenant. A follow-up on a closed conversation is rejected until the customer starts a new chat. An explicit new contact submission reopens a resolved/closed ticket on a still-active conversation, with an audit event. Saving contact details does not send an email or promise a response time; the team can use the saved address for manual follow-up.

Contact follow-ups are tracked independently from live handoff after the customer submits them. For an offline ticket still managed by handoff, only its status and assignee follow live assignment; subject, priority, and internal notes are preserved. Manually changing status or assignee switches to team control. Resolved/closed tickets are never silently reopened by the queue reconciler. Resolving a ticket does not close its conversation or prevent the customer from sending another message in that conversation.

Every ticket mutation and its `TicketEvent` records commit in one transaction. Subject, status, priority, and assignee changes record before/after values and the actor's name. Internal notes are append-only activity events, with no edit/delete endpoint. Handoff automation is audited as System activity; closing a handoff-managed ticket records the acting agent. Removing a member unassigns their tickets, increments versions, records a System event, and leaves those tickets under manual control. Historical author names survive membership removal. SQL handles the column-specific foreign-key behavior and removal audit trigger that Prisma cannot model fully.

Ticket updates require the version loaded by the editor. Concurrent edits return `409` rather than overwrite newer fields. The editor retains unsaved fields and offers **Reload ticket**, which explicitly replaces them with the latest values. Ticket creation, note submission, and contact submission use client-generated UUID request IDs for safe retries; reusing an ID with different content returns `409`. Audit activity loads the latest 50 events and supports **Load older activity** using a scoped cursor. Existing Phase 5 tickets receive an `IMPORTED` event identifying their migration snapshot; earlier changes are not fabricated as historical audit events.

Internal notes and audit payloads are available only to authenticated workspace members. The public contact endpoint returns only the ticket and conversation IDs. Public widget history and socket snapshots omit internal ticket notes. Customer contact values live on the scoped customer record; the audit records which contact fields were submitted rather than copying email/name values into immutable payloads. No customer data or note bodies are added to application logs. Contact submissions share the widget chat write budget and fail closed if Redis is unavailable.

| Ticket API                | Method | Purpose                                                                          |
| ------------------------- | ------ | -------------------------------------------------------------------------------- |
| `/api/tickets`            | GET    | Search/filter with `q`, `status`, `priority`, `assignee`, `page`, and `limit`    |
| `/api/tickets`            | POST   | `{ requestId, subject, priority?, assigneeId?, conversationId?, note? }`         |
| `/api/tickets/:id`        | GET    | Ticket, contact context, latest activity, and linked conversation history        |
| `/api/tickets/:id`        | PATCH  | `{ version, subject?, status?, priority?, assigneeId? }`; null unassigns         |
| `/api/tickets/:id/notes`  | POST   | `{ requestId, body }`; append an internal note                                   |
| `/api/tickets/:id/events` | GET    | Latest 50 activity events; `before` seeks to older events in this ticket         |
| `/api/widget/contact`     | POST   | Widget bearer token plus `{ requestId, conversationId?, name, email, message? }` |

Use `assignee=me`, `assignee=unassigned`, or a workspace membership ID. All ticket APIs derive the tenant from the dashboard session and enforce service-level access checks. Mutations require the app origin and strict JSON schemas. Unknown foreign tickets, conversations, assignees, and activity cursors return `404`; stale versions and conflicting idempotency keys return `409`. Subject length is capped at 160 characters, internal notes at 5,000, and contact messages at 2,000.

Phase 6 tests cover automatic offline/contact tickets, duplicate prevention, manual overrides, concurrent edits, search/filter pagination, audit pagination, membership removal, and cross-tenant/customer boundaries. The browser test turns an offline widget request into a ticket, captures contact details, assigns/changes priority, adds a private note, handles a stale edit, resolves the ticket, reloads it, follows conversation links, and creates a manual ticket. This flow works without live AI provider credentials.

## Architecture

- `src/app`: pages and thin REST Route Handlers.
- `src/components`: shared UI and feature components; Tailwind v4 and shadcn/ui conventions.
- `src/server/services`: business logic, including dependency health orchestration.
- `src/server/repositories`: all Prisma database access.
- `src/lib`: environment, database/Redis clients, logger, UI utilities.
- `prisma`: schema and checked-in SQL migrations; the initial migration installs pgvector.
- `tests/unit`, `tests/integration`, `tests/e2e`: Vitest and Playwright.

LLM, embedding and storage providers, RAG modules, queues, workers, and the Socket.IO server live in their own modules. Background workers and WebSockets are independent Node processes in this repository; no Express server or monorepo tooling is introduced. SQL migrations retain the vector index, conversation identity/capacity checks, and the column-specific `ON DELETE SET NULL (assignedAgentId)` behavior that Prisma cannot fully model.

## Analytics and API documentation

Owners and admins can open `/dashboard/analytics`. Swagger UI is at `/api/docs`, with the Zod-generated OpenAPI specification at `/api/docs/openapi.json`. Sign in to try protected dashboard endpoints. Widget endpoints require a scoped bearer token and the application origin. Auth.js endpoints use their own CSRF and form flow.

Analytics dates are inclusive UTC calendar dates, limited to 366 days, defaulting to the last 30 days. The app persists report requests; the standalone worker picks them up every five seconds and retries failed computations on subsequent passes. Reports use a repeatable-read database snapshot, refresh on access after 60 seconds, and have an additional 30-second Redis cache. A saved report remains readable during cache outages. Keep `npm run worker` running; a new report shows a pending state until computed.

Conversation metrics use customer conversations created in the date range, excluding admin test chats. AI resolution rate is AI-only closed conversations divided by all closed conversations. Handoff rate counts conversations ever handed off, including those later returned to AI. Average first response and resolution times use elapsed seconds from conversation creation and exclude missing timestamps. Historical first responses are backfilled from messages; historical handoff uses the stored handoff timestamp; historical closure times are backfilled only when a persisted closure message exists. Unknown historical timings remain excluded.

Ticket volume counts tickets created in the range. **Current backlog** counts all current OPEN/PENDING tickets regardless of date; it is not a historical backlog estimate. CSAT uses submission dates and reports average score, response count, and positive (4–5) percentage. Customers may end an answered AI conversation, or an agent may close a human conversation. Closed conversations prompt for one 1–5 rating and an optional comment; identical retries are safe, changes return 409, and customer ownership is enforced.

Usage includes completed AI generations, including admin test chats, grouped by provider and model. It excludes embeddings, failed calls, and cancelled generations. Missing token counts and unpriced calls are reported explicitly. Optionally set `LLM_PRICING_JSON` to a JSON map such as `{"provider:model":{"inputPerMillion":2,"outputPerMillion":8}}` using your actual USD prices; these example numbers are illustrative. Estimates are persisted per completed generation and do not change when configuration changes. Historical unpriced calls remain unknown; known cost is a partial total when unpriced calls exist. Configure the same value in the application process that handles chat.

Integration tests compare analytics against seeded data and check UTC boundaries and tenant access. Browser tests cover saved feedback across reloads and Swagger UI in the standalone build.

## Phase 8 deployment

The production stack runs on a single x86-64 Linux EC2 host. Nginx serves HTTPS and routes web/API traffic to the standalone Next.js app and `/socket.io/` to the realtime process. The worker handles ingestion and analytics. PostgreSQL and Redis have private Compose networking and persistent volumes. Knowledge files go to private AWS S3. The app, worker and websocket use a restricted PostgreSQL login. A separate owner runs migrations. The local development Compose file is still available for direct ports and RustFS.

### Verify locally

```sh
docker build --target runner -t relay-app:local .
docker build --target worker -t relay-ops:local .
docker build --target verification -t relay-verify:local .
npm run verify:release -- --load
```

The gate creates a separate Compose project with private PostgreSQL, Redis, and RustFS, a temporary TLS certificate, and deterministic provider fixtures. It runs the full Playwright suite through Nginx and removes the disposable volumes afterward. It uses the production app and worker images. The verification image supplies browsers and fixtures, and stays outside the live stack. The optional load run measures first SSE delta, stream completion, Socket.IO handshake, and conversation join p95 under concurrent chat. Set `LOAD_CONCURRENCY` (1–24, default 8) to vary the sample. These timings measure the app and proxy with fixtures. Measure live provider latency independently.

The local verification run passed all 12 browser tests, restored a PostgreSQL dump into a fresh database, and completed 8 of 8 concurrent chat and WebSocket sessions. With fixture providers, p95 was 1.42 seconds to the first streamed text and 193 milliseconds to connect a WebSocket.

Start with `DB_POOL_MAX=8` per process and `WORKER_CONCURRENCY=2`. Budget connections across all app, websocket and worker replicas, plus migration and backup clients. Increase worker concurrency after checking queue age, Postgres connections, retries, provider limits, and available memory. Run one Socket.IO replica on this Compose stack. Horizontal scaling needs a separate capacity check and affinity if HTTP polling is enabled at the edge.

### Prepare EC2

1. Install current Docker Engine, Docker Compose 2.24.4 or newer, Node.js 22.12+, Bash, curl, and Certbot. Attach an encrypted EBS volume for persistent data and backups. Allow inbound 80/443 and restrict SSH to the release runner's network. Point the canonical DNS hostname at the instance. The GitHub runner must be able to reach SSH and the public HTTPS health endpoint. Use a runner with known egress if your security group requires a fixed source address.
2. Create a private S3 knowledge bucket and grant the instance role bucket health and scoped read, write, and delete permissions. Configure `PUT` CORS for exactly `https://APP_HOST` with `content-type` and `x-amz-checksum-sha256` allowed. Stage uploads expire under `uploads/` after one day. Enable object versioning for recovery. Use IMDSv2 and verify the AWS SDK in Docker can reach the instance role credentials. On a single Docker bridge this can require an IMDS response hop limit of 2.
3. Install the TLS certificate and its chain in `/etc/letsencrypt/live/APP_HOST/`. Before the proxy exists, issue it with Certbot standalone on port 80 or a DNS challenge. Create the ACME webroot directory if using webroot renewal. For renewal, run Certbot against the mounted webroot and reload Nginx with `docker compose exec -T nginx nginx -s reload` from the current release using the Compose flags below. Check certificate renewal before launch.
4. Give a dedicated deploy user access to Docker and create `~/relay` for its releases. Docker daemon access grants host-level control. Copy [.env.production.example](.env.production.example) to `~/relay/.env`, mode 0600. Set the hostname, bucket, region and runtime keys. Generate distinct values for `AUTH_SECRET`, `POSTGRES_PASSWORD`, `POSTGRES_RUNTIME_PASSWORD`, and `REDIS_PASSWORD` using `openssl rand -hex 32` once per value. Preserve the database bootstrap password with the volume. For private GHCR packages, authenticate Docker as the deploy user with a read-only package credential kept on the host.
5. Configure the GitHub `production` Environment. Set variables `EC2_HOST`, `EC2_USER`, `RELAY_PUBLIC_URL` and secrets `EC2_SSH_KEY`, `EC2_KNOWN_HOSTS`. Verify the host key out of band before saving the OpenSSH known-hosts line. Restrict who can create release tags and use GitHub Environment approval if required by your release process.

### Release and recover

A `vX.Y.Z` tag starts the [EC2 release workflow](.github/workflows/release.yml). It builds and pushes separate app, operations and verification images to GHCR. The host pulls by digest and runs the disposable release gate on EC2. A passing gate is followed by a pre-migration backup for an existing deployment, migration, service health checks and an HTTPS smoke check. Review migrations for compatibility with the previous app before releasing. The workflow updates `~/relay/current` after the Compose health checks pass.

From a release directory on the server, use:

```bash
compose=(docker compose --project-name relay-production \
  --env-file "$HOME/relay/.env" --env-file images.env -f compose.production.yml)
"${compose[@]}" ps
"${compose[@]}" logs --tail 80 app worker websocket nginx
"${compose[@]}" exec -T nginx nginx -t
```

Logs rotate at five files of 10 MB per service. Nginx access logs omit query strings and invitation tokens. Web/API mutations accept the canonical `AUTH_URL` origin. Socket.IO validates that same origin and current tenant membership or widget permission. The public reverse proxy replaces client-supplied forwarded IP headers. Keep Nginx as the only public ingress. The widget retains its per-site `frame-ancestors` policy while other routes deny framing. The npm advisory check runs during release. Tenant isolation, role changes, token ownership and origin restrictions are exercised in the automated suites. Self-registered owners still lack email verification and account recovery.

Install the nightly timer under the deploy user or schedule `bash "$HOME/relay/current/scripts/backup-postgres.sh"` with your existing scheduler. For systemd, copy the two files from `~/relay/current/deploy/systemd/` to `~/.config/systemd/user/`, enable linger for the deploy user, and run `systemctl --user daemon-reload` followed by `systemctl --user enable --now relay-backup.timer`. Put the optional S3 destination in `~/relay/backup.env`. The script creates a custom-format dump, checks its archive listing, writes a SHA-256 sidecar and retains 14 days locally. Configure `RELAY_BACKUP_S3=s3://private-bucket/prefix` with a backup-only IAM permission and bucket encryption/lifecycle for off-host retention. Monitor the scheduled job and periodically restore a dump into a disposable Postgres instance with the same pgvector image and roles. Verify the checksum before restoring. Preserve S3 object versions separately. For an app rollback with a compatible schema, open the previous release directory and use its Compose command above with `up -d --no-deps --wait app worker websocket nginx`. Restore the database from backup only as part of a planned recovery with writes stopped and with the corresponding S3 object versions available.
