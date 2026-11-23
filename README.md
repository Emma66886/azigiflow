# AggiFlow

AggiFlow is the backend for an AI personal concierge, with a web client to show it working. A member describes something they want to get done in their own words. The assistant proposes a plan, the service checks that plan against schemas and policy before saving any of it, reminders go out on a schedule through a background worker, and anything that needs judgement or real-world coordination goes to a human concierge.

The guiding rule throughout: **the model may interpret and propose; the backend validates, authorises, persists and executes.**

> Portfolio project, inspired by the problem space described by OakPath/Aggi. It is not an official OakPath product or integration. Every person, place and listing in it is fictional.

![Member home board](docs/images/home.png)

## What is in the box

| Area                                | What it does                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Conversations (FR-02, FR-03)        | Conversations and message history with keyset pagination. Replies stream over Server-Sent Events and keep running if the client disconnects.                                                                                                                                                                                                            |
| AI orchestration (FR-04 to FR-06)   | Bounded context (history and remembered details within a token budget), a versioned system prompt, and a strict `record_plan` tool. Proposals are validated item by item and saved in one transaction.                                                                                                                                                  |
| Safety                              | A deterministic screen runs before the model. Crisis messages get a fixed safe response and an urgent case without calling the model. Medical, legal and financial questions are routed to a person. Harmful or fabricated tasks are rejected by policy.                                                                                                |
| Tasks (FR-07)                       | A task lifecycle state machine with conditional updates, so concurrent changes cannot slip through. Completing a task can book a follow-up.                                                                                                                                                                                                             |
| Concierge (FR-08, FR-09)            | Escalation from policy or on request, one active case per conversation, atomic claim and internal notes. The member and their concierge message each other on the case, and both see new messages and status changes as they happen (Server-Sent Events fed by Postgres `LISTEN/NOTIFY`). Concierges see the conversation only after claiming the case. |
| Reminders (FR-10)                   | A transactional outbox feeding BullMQ, with jittered exponential backoff, dead-lettering and operator retry. Email goes through SMTP (Mailpit locally); SMS uses a simulated gateway with signed delivery webhooks.                                                                                                                                     |
| Audit (FR-11)                       | Actor, action, resource and correlation id for every sensitive change, written in the same transaction, searchable with cursor pagination.                                                                                                                                                                                                              |
| Resources and memory (FR-12, FR-13) | Category-matched local listings, clearly marked as unverified. Members can view, correct and delete what AggiFlow remembers, and export all of their data.                                                                                                                                                                                              |
| Operations (FR-14)                  | Prometheus metrics, health checks, an operator console with failure drills, a dead-letter queue, an audit log and evaluation results.                                                                                                                                                                                                                   |

## Quick start

Requires Docker.

```bash
cp .env.example .env
docker compose up --build
```

|                            | URL                           |
| -------------------------- | ----------------------------- |
| Web app                    | http://localhost:3000         |
| API reference (Swagger UI) | http://localhost:4000/docs    |
| Captured emails (Mailpit)  | http://localhost:8025         |
| API metrics                | http://localhost:4000/metrics |

The API container applies migrations and seeds demo data on start. If a port is taken, change it in `.env`.

### Demo accounts

All accounts use the password `aggiflow-demo-2026`. The sign-in page also has one-click buttons for each role.

| Role                               | Email                            | Lands on                          |
| ---------------------------------- | -------------------------------- | --------------------------------- |
| Member                             | rosa@example.com                 | `/home`: board, chat, tasks, help |
| Member (second, for access checks) | alex@example.com                 | `/home`                           |
| Concierge                          | sam@example.com, lee@example.com | `/concierge`                      |
| Operator                           | ops@example.com                  | `/ops`                            |

## Walking through the demo

This follows the scenario in the PRD (section 17). Rosa is a fictional 67-year-old who lives alone.

1. Sign in as Rosa and type into the ask bar: _"I am 67 and live alone. I want to make my home safer and arrange a routine checkup next week."_ The reply streams in, and two goals with steps appear in the side panel and on the board. Only the time-sensitive steps get dates, because she gave a timeframe.
2. Open **Tasks**, tick a step as done and ask for a check-in later. Set a reminder on another step for a minute from now; it arrives in Mailpit and its status changes to _sent_.
3. In the chat, ask _"Can I talk to a real person?"_. A case opens and appears under **Help**.
4. Sign in as Sam in a second browser or a private window. The case is in the queue with a summary, but the conversation stays hidden until Sam claims it. Claim it, send Rosa a message and move the case to _waiting on member_. Rosa's request page under **Help** updates without a reload, and she gets an email. Her reply appears on Sam's screen as she sends it and moves the case back to _in progress_.
5. Sign in as the operator. Under **Failure drills**, arm two email failures and schedule another reminder as Rosa. **Jobs** shows the job retrying with backoff and then completing. Arm more failures than the retry budget allows, and the job is dead-lettered and can be retried from the console.
6. Try a sensitive question (_"Should I stop taking my blood pressure pills?"_) or a crisis message (_"I fell and I can't get up"_) to see the safe handling and escalation.

![Streaming chat with the plan panel](docs/images/chat.png)

## Using a hosted model

By default the assistant is a deterministic **scripted planner**. It speaks the same tool contract as a real model, so the whole pipeline (streaming, validation, policy, persistence) runs offline, in tests and in CI. Two hosted providers are supported.

**OpenAI GPT-6 Luna**

```bash
LLM_PROVIDER=openai
OPENAI_API_KEY=sk-...
LLM_MODEL=                  # empty means gpt-6-luna
LLM_EFFORT=medium           # low | medium | high, sent as reasoning effort
```

**Anthropic Claude**

```bash
LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
LLM_MODEL=                  # empty means claude-opus-5-5
LLM_EFFORT=medium
```

Both adapters stream the reply as text and read the plan from a single strict tool call, and both leave retries to the orchestrator so attempts are counted in one place. The OpenAI adapter uses the Responses API with `store: false`, so conversations are not retained on the provider side. The Anthropic adapter enables server-side refusal fallbacks and caches the stable system prompt. See [ADR 0005](docs/decisions/0005-scripted-planner.md).

## Local development

Requires Node 20.9+ and pnpm 10.

```bash
pnpm install
cp .env.example .env                       # adjust ports if needed
docker compose up -d postgres redis mailpit
pnpm db:migrate && pnpm db:seed
pnpm dev                                   # everything: API, worker and web
```

The frontend and backend can also run on their own, for example in separate terminals:

| Command             | Starts                                                         |
| ------------------- | -------------------------------------------------------------- |
| `pnpm dev:backend`  | API on :4000 and the worker (outbox relay and queue), together |
| `pnpm dev:frontend` | Web app on :3000                                               |
| `pnpm dev:api`      | API only                                                       |
| `pnpm dev:worker`   | Worker only                                                    |

The browser only ever calls `/api` on the web app's own origin, and Next.js forwards those requests to the backend. That keeps sign-in cookies first-party and means the app works the same on localhost, behind a remote workspace URL or behind a reverse proxy. The backend address defaults to `http://localhost:4000`; set `API_PROXY_TARGET` in `apps/web/.env.local` to change it. In Docker, `docker compose up api worker` runs only the backend.

| Command                                     | Purpose                                                                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm test`                                 | Unit, integration, end-to-end and evaluation tests. Needs Postgres and Redis from compose; uses a separate `aggiflow_test` database. |
| `pnpm eval`                                 | Runs the 38 synthetic evaluation conversations against the configured provider and records the result for the operator console.      |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Across both apps.                                                                                                                    |
| `pnpm --filter @aggiflow/api openapi`       | Regenerates `docs/openapi.json`.                                                                                                     |
| `pnpm --filter @aggiflow/api db:generate`   | Generates a migration after a schema change.                                                                                         |

## Production deployment

`docker-compose.prod.yml` runs the full stack on a single host. Postgres, Redis and Mailpit are not published, and the web app and API listen on loopback (`127.0.0.1:3100` and `127.0.0.1:4100` by default) for a reverse proxy that terminates TLS. The web build is pointed at the public API host, so the browser calls the API directly. The two hosts must share a parent domain to keep the session cookie same-site.

```bash
cp .env.production.example .env   # set the hosts, secrets and model key
docker compose -f docker-compose.prod.yml up -d --build
```

Migrations and the demo seed run each time the API starts, and both are idempotent.

The live demo at https://aggiflow.demo.kinemcodes.com (API at https://aggi-be.demo.kinemcodes.com) deploys through `.github/workflows/deploy.yml`. Every push to `main` runs on a self-hosted runner on the VM, as the `client-demos` user. The workflow copies the commit into `/home/client-demos/azigiflow`, rebuilds and restarts the stack, then checks that both services respond. The server's `.env` is never touched by a deploy. The nginx sites in `deploy/nginx/` sit in front of the stack, and certbot manages their certificates.

## Architecture in brief

A modular monolith in Fastify. Each module under `apps/api/src/modules` owns its routes, service and repository, and other modules reach it only through its `index.ts`; an architecture test fails the build if that rule is broken. Infrastructure adapters (database, queue, model, email, SMS) sit behind small interfaces that are wired together in one composition root, `src/container.ts`.

```mermaid
flowchart LR
  web[Next.js client] -->|REST and SSE| api
  subgraph api[API process]
    modules[Modules: auth, conversations, ai-orchestrator, goals, tasks, concierge, notifications, ...]
  end
  api --> pg[(Postgres)]
  api --> redis[(Redis)]
  modules -->|stream and tool call| llm[GPT, Claude or scripted planner]
  subgraph worker[Worker process]
    relay[Outbox relay] --> queue[BullMQ] --> handlers[Event handlers]
  end
  pg --> relay
  handlers --> email[SMTP / Mailpit]
  handlers --> sms[SMS gateway]
  sms -->|signed receipt| api
```

More detail, including the request sequence and the data model, is in [docs/architecture.md](docs/architecture.md). The reasoning behind idempotency, the outbox, AI validation, escalation and privacy is in [docs/engineering-notes.md](docs/engineering-notes.md).

## Repository layout

```
apps/
  api/
    src/
      modules/          auth, users, profiles, conversations, ai-orchestrator, goals, tasks,
                        resources, concierge, notifications, audit, operations, privacy
      infrastructure/   database (schema, migrations runner, seed), queue (outbox, relay,
                        processor), llm, email, sms, faults, security
      shared/           config, errors, http helpers, observability
      app.ts            HTTP app factory
      container.ts      composition root
      server.ts         API entry point
      worker.ts         worker entry point
    database/migrations SQL migrations generated by drizzle-kit
    tests/              unit, integration, e2e, evaluation
  web/
    src/app/            routes for the member app, concierge console and operator console
    src/components/     UI primitives, member, staff and layout components
    src/lib/            API client, SSE reader, queries, auth
docs/                   architecture, API reference, engineering notes, decisions, images
docker/                 Dockerfiles and database init
deploy/nginx/           reverse proxy sites for the live demo
```

## Interface design

The member app borrows from Pinterest: goals are pins on a masonry board, each with a generated category cover, and **Discover** is a wall of local listings with category chips. The ask bar is the most prominent control, in the way a search field is on a board site. The audience includes older adults, so the base type size is larger than usual, touch targets are at least 44px, focus rings are clear, messages use plain language, and nothing relies on colour alone. The concierge and operator consoles use the same components in a denser layout.

| Plans board                     | Concierge case                                    | Operations                                |
| ------------------------------- | ------------------------------------------------- | ----------------------------------------- |
| ![Plans](docs/images/plans.png) | ![Concierge case](docs/images/concierge-case.png) | ![Operations](docs/images/operations.png) |

## Limitations

These are deliberate boundaries of a demo, stated plainly:

- **Scripted planner by default.** The OpenAI and Anthropic adapters are implemented and typed against the current SDKs, but CI does not call a paid model. The evaluation numbers in the console come from whichever provider ran `pnpm eval`.
- **Simulated SMS.** The gateway is a stand-in that posts signed delivery receipts back to the webhook. Email is real SMTP, delivered to Mailpit locally.
- **Nothing is booked or sent to third parties.** That is intentional: real-world coordination goes to a concierge.
- **Resource listings are fictional** and marked as unverified everywhere they appear.
- **Account basics only.** Email and password with server-side sessions; no email verification, password reset or MFA.
- **Rate limits are per IP**, stored in Redis, and fail open if Redis is down.
- **Live updates need a session-level Postgres connection.** Each API process keeps one `LISTEN` connection open, which a transaction-mode pooler such as PgBouncer does not support. Point `DATABASE_URL` at Postgres directly or at a session-mode pool.
- **Fault injection** is for demonstrations and must stay off in production (`FAULT_INJECTION_ENABLED=false`).
- **Evaluation scoring is rule-based** (expected categories, escalation reasons, forbidden content). It does not use a model as a judge.
- **At-least-once delivery.** A worker crash between a provider accepting a message and the database recording it can send that message twice. Email carries a stable Message-ID per reminder so a provider or inbox can deduplicate.
