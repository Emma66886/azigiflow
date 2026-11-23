# Architecture

AggiFlow runs as two processes from one codebase: the **API** (Fastify, HTTP and SSE) and the **worker** (outbox relay and queue consumer). Both use the same modules and the same composition root, and differ only in their entry point. Postgres is the system of record. Redis holds the job queue, rate-limit counters and armed demo faults, and nothing that cannot be rebuilt from Postgres.

## Modules

Each module owns its HTTP routes, a service holding the business rules, and a repository holding the queries. Other modules may only import a module's `index.ts`. `tests/unit/architecture.test.ts` checks this rule, and also checks that `infrastructure/` and `shared/` never import from `modules/`.

| Module            | Responsibility                                                                 | Depends on                                                         |
| ----------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `audit`           | Writes audit events inside the caller's transaction; operator search           |                                                                    |
| `users`           | Accounts, staff management, deactivation                                       | audit                                                              |
| `profiles`        | Member settings, consent, remembered details, channel checks                   | users, audit                                                       |
| `auth`            | Registration, login, opaque sessions, the `authenticate` and `authorize` hooks | users, profiles, audit                                             |
| `conversations`   | Conversations and messages, idempotent member messages                         | audit                                                              |
| `goals`           | Goals; progress is read through an injected interface                          |                                                                    |
| `tasks`           | Task lifecycle state machine, completion events                                | goals, profiles, audit                                             |
| `resources`       | Seeded local listings and recommendations                                      | goals (routes only)                                                |
| `concierge`       | Escalation, case lifecycle, notes and member replies, live case updates        | conversations, profiles, users, audit                              |
| `notifications`   | Reminders, delivery handlers, case emails, SMS webhook                         | tasks, profiles, users, concierge, audit                           |
| `ai-orchestrator` | Safety screen, context, model call, proposal policy, turn persistence          | conversations, profiles, goals, tasks, concierge, resources, audit |
| `operations`      | Overview metrics, outbox management, faults, evaluations                       | ai-orchestrator, concierge, notifications, audit                   |
| `privacy`         | Member data export                                                             | most modules (read only)                                           |

The graph has no cycles. Where a dependency would have run the other way, as with goal progress needing task counts, the dependent module defines a small interface and the composition root passes in the implementation.

## An assistant turn

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant T as TurnService
  participant DB as Postgres
  participant M as Model adapter
  C->>T: POST /conversations/:id/messages (Idempotency-Key)
  T->>DB: insert member message (unique on conversation + key)
  alt key seen before and a reply exists
    T-->>C: replay the stored result
  end
  T->>DB: start ai_run (one running run per message)
  T->>T: safety screen
  alt crisis
    T-->>C: fixed safe response (no model call)
  else
    T->>DB: load profile facts, active goals, recent history
    T->>M: system prompt + bounded context + record_plan tool
    M-->>C: text deltas over SSE
    M-->>T: raw tool input
  end
  T->>T: validate envelope, then each item, then apply policy
  T->>DB: one transaction: goals, tasks, case, facts, reply, run metadata, audit, outbox
  T-->>C: assistant.completed with the stored result
```

Points worth calling out:

- The member message is stored before the model is called, so nothing the member wrote is lost if the model fails.
- Retries happen only before the first token streams. After that, a retry would show the member duplicated text, so the turn fails honestly and the same key can be sent again.
- The stored reply is authoritative. If validation rejected part of the plan, the stored text says so, and the client swaps the streamed text for it.
- A client disconnect does not cancel the turn. Writes to a closed stream are dropped, and the result is persisted as normal.

## Background work

```mermaid
sequenceDiagram
  autonumber
  participant S as Service (in a transaction)
  participant O as outbox_events
  participant R as Relay
  participant Q as BullMQ
  participant W as Processor
  S->>O: insert event (unique idempotency key) with the business change
  R->>O: claim due events (FOR UPDATE SKIP LOCKED)
  R->>Q: add job, job id = event id
  Q->>W: deliver
  W->>O: skip if already completed or dead-lettered
  W->>W: run handler (guards its own side effects)
  alt success
    W->>O: completed
  else transient failure
    W->>O: retrying, attempts, last error
    Q->>W: redeliver after jittered backoff
  else permanent failure or attempts exhausted
    W->>O: dead_lettered
    W->>W: onDeadLetter hook, for example mark the reminder failed
  end
```

Events are published when they become due (`available_at <= now()`), so scheduled reminders do not live in Redis as delayed jobs. Losing Redis loses nothing: a sweeper returns stale claims to `pending`, and publishing again is harmless because the job id is the event id.

| Event                 | Raised by                            | Handler                                          |
| --------------------- | ------------------------------------ | ------------------------------------------------ |
| `reminder.due`        | scheduling a reminder or a follow-up | send through email or SMS, record delivery state |
| `task.completed`      | completing a task                    | cancel due-date reminders, book any follow-up    |
| `case.created`        | escalation                           | notify the concierge inbox (no member content)   |
| `case.member_update`  | status change or member-visible note | email the member if they have opted in           |
| `case.member_replied` | member reply on an assigned case     | email the assigned concierge (no member content) |

## Live case updates

Members and concierges see case changes without reloading. Each API process holds one dedicated Postgres connection that `LISTEN`s on `concierge_case_changes`, and each open browser holds a Server-Sent Events stream.

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser (EventSource)
  participant A as API process
  participant DB as Postgres
  B->>A: GET /v1/concierge-cases/events
  A->>DB: LISTEN concierge_case_changes (shared per process)
  A-->>B: ready
  B->>A: refetch the help requests on screen
  Note over A,DB: another request, for example a concierge sending a message
  A->>DB: one transaction: note, audit event, outbox event, pg_notify
  DB-->>A: notification, delivered only on commit
  A->>A: filter for this viewer
  A-->>B: case.changed { case_id }
  B->>A: refetch through the normal endpoint
```

- `pg_notify` runs inside the transaction that makes the change, so a change that rolls back is never announced, and notifications arrive in commit order.
- A notification carries ids and an audience: the member (unless the change was staff-only, such as an internal note), the concierges involved, and whether the unclaimed queue changed. Each stream drops what its viewer should not hear about.
- Streams carry ids only. Clients refetch through the ordinary endpoints, so access rules live in one place and the stream is never a second path to case content.
- `ready` is sent only once `LISTEN` is active, and clients refetch on `ready`. Together these mean nothing committed around the time of a (re)connect is missed.
- If the `LISTEN` connection drops, every stream is ended. Browsers reconnect, which reopens the connection, and refetch on `ready`.
- Several API processes each hold their own connection and Postgres notifies all of them. Redis is not involved.

## Data model

```mermaid
erDiagram
  users ||--o| member_profiles : has
  users ||--o{ sessions : has
  users ||--o{ profile_facts : remembers
  users ||--o{ conversations : owns
  conversations ||--o{ messages : contains
  messages ||--o| messages : "reply_to"
  conversations ||--o{ ai_runs : records
  users ||--o{ goals : owns
  goals ||--o{ tasks : contains
  tasks ||--o{ reminders : schedules
  users ||--o{ concierge_cases : opens
  concierge_cases ||--o{ case_notes : has
  concierge_cases }o--o{ messages : "linked context"
  users ||--o{ concierge_cases : "assigned to"
```

Supporting tables: `outbox_events`, `audit_events`, `webhook_receipts`, `resources`, `evaluation_runs`.

Constraints that carry business rules, rather than leaving them to application code:

| Constraint                                                        | Rule it enforces                        |
| ----------------------------------------------------------------- | --------------------------------------- |
| `messages (conversation_id, client_request_id)` unique            | A retried message is stored once        |
| `messages (reply_to_id)` unique                                   | One reply per member message            |
| `ai_runs (trigger_message_id) where status = 'running'` unique    | One turn in flight per message          |
| `concierge_cases (conversation_id) where status is active` unique | One active case per conversation        |
| `concierge_cases (member_id, idempotency_key)` unique             | A retried help request opens one case   |
| `case_notes (case_id, idempotency_key)` unique                    | A retried member reply is stored once   |
| `reminders (member_id, idempotency_key)` unique                   | A retried schedule creates one reminder |
| `outbox_events (idempotency_key)` unique                          | Each intent becomes one job             |
| `webhook_receipts (provider, event_id)` unique                    | Each provider receipt is applied once   |

All keys are UUIDs, all timestamps are `timestamptz`, and member time zones are stored on the profile. Indexes follow the PRD's guidance: member and created time, task status and due date, case status and assignee, outbox status and due time.

## Request context and correlation

Every request gets an id: the caller's `x-request-id` when it is well formed, otherwise a new UUID. It is returned as a response header, included in every error body as `request_id`, attached to every log line, written to audit events as `correlation_id`, and copied onto outbox events, so one id follows a change from the HTTP request through to the worker that delivered its email.

## Observability

- **Logs.** Structured JSON from pino. Credentials, cookies, message content, email addresses and phone numbers are redacted by path, and a test checks that member text never reaches the logs.
- **Metrics.** Prometheus on `/metrics` (API) and on port 9465 (worker): HTTP rate and latency, model calls by outcome, latency, tokens and estimated cost, proposal outcomes and rejected items by rule, escalations by reason, deliveries by channel and outcome, job retries and dead letters, and queue depth.
- **Health.** `/health/live` for liveness, and `/health/ready`, which fails if Postgres is down and reports `degraded` if Redis is.
- **Operator console.** `/ops` reads the same data the metrics come from, for demos without a metrics stack.

## Deployment shape

The API is stateless: sessions are in Postgres and rate-limit counters in Redis, so it scales horizontally. Workers scale on their own; relays claim with `SKIP LOCKED`, and job ids make duplicate publishes harmless. Migrations run as a separate step before the new version starts (in compose, as part of the API container's start command).
