# API reference

The full, generated reference is served at `/docs` (Swagger UI) and exported to [`openapi.json`](openapi.json). This page covers the conventions that apply across every endpoint, and gives examples of the main flows.

## Conventions

- **Versioning.** Every endpoint is under `/v1`.
- **Format.** JSON in and out, with snake_case fields and ISO 8601 timestamps in UTC.
- **Authentication.** Log in to receive an httpOnly `aggiflow_session` cookie, which browsers use. The same token is returned in the body for API clients, to send as `Authorization: Bearer <token>`.
- **Authorization.** Roles are `member`, `concierge` and `admin`. A member's resources are scoped to the session, never to an id in the request body. A resource that exists but belongs to someone else returns `404`, so that its existence is not disclosed.
- **Validation.** Requests are validated against shared Zod schemas. Unknown fields are ignored, never trusted.
- **Idempotency.** Send `Idempotency-Key` on `POST /conversations/:id/messages`, `POST /reminders`, `POST /concierge-cases` and `POST /concierge-cases/:id/replies`. A repeat with the same key returns the original result (status `200` and the header `idempotent-replayed: true`) without creating anything. Reusing a key for a different message returns `422 idempotency_key_reused`.
- **Pagination.** Message history and audit search use opaque keyset cursors: `?limit=30&cursor=...` returns `page.next_cursor` and `page.has_more`.
- **Correlation.** Send `x-request-id` to correlate with your own logs; it is echoed back. Otherwise one is generated.

### Errors

Every error has the same envelope:

```json
{
  "error": {
    "code": "validation_failed",
    "message": "Some fields need attention.",
    "request_id": "6f1c2c1e-6c55-4b47-9a8b-3c1d1b0e2f41",
    "details": [{ "field": "password", "message": "Use at least 12 characters" }]
  }
}
```

| Status | When                                                                                                                 |
| ------ | -------------------------------------------------------------------------------------------------------------------- |
| 401    | Not signed in, or the session has expired or been revoked                                                            |
| 403    | Signed in, but the role does not allow the action                                                                    |
| 404    | Not found, or not visible to the caller                                                                              |
| 409    | A state conflict: an invalid transition, a case already claimed, a turn already running, a reply to a closed request |
| 422    | Validation failed; `details` lists the fields                                                                        |
| 429    | Rate limited                                                                                                         |
| 503    | The assistant could not respond. Nothing in the member's plan was changed                                            |

## Endpoints

| Method           | Path                              | Who                       | Purpose                                                      |
| ---------------- | --------------------------------- | ------------------------- | ------------------------------------------------------------ |
| POST             | `/v1/auth/register`               | anyone                    | Create a member account and session                          |
| POST             | `/v1/auth/login`                  | anyone                    | Start a session                                              |
| POST             | `/v1/auth/logout`                 | signed in                 | End the session                                              |
| GET, PATCH       | `/v1/me`                          | signed in (PATCH: member) | Account, profile, channels and consent                       |
| GET, POST        | `/v1/me/facts`                    | member                    | Remembered details                                           |
| PATCH, DELETE    | `/v1/me/facts/:id`                | member                    | Correct or delete a detail                                   |
| GET              | `/v1/me/export`                   | member                    | Download everything held about the member                    |
| GET, POST        | `/v1/conversations`               | member                    | List or start conversations                                  |
| GET, DELETE      | `/v1/conversations/:id`           | member                    | Read or permanently delete                                   |
| GET              | `/v1/conversations/:id/messages`  | member                    | Paginated history                                            |
| POST             | `/v1/conversations/:id/messages`  | member                    | Send a message and run an assistant turn (SSE or JSON)       |
| GET, POST        | `/v1/goals`                       | member                    | List with progress, or create                                |
| GET, PATCH       | `/v1/goals/:id`                   | member                    | Read or update                                               |
| GET, POST        | `/v1/tasks`                       | member                    | List (filter by `status`, `goal_id`, `due_before`) or create |
| GET, PATCH       | `/v1/tasks/:id`                   | member                    | Read or update details and status                            |
| POST             | `/v1/tasks/:id/complete`          | member                    | Complete, optionally booking a follow-up                     |
| GET, POST        | `/v1/reminders`                   | member                    | List with delivery state, or schedule                        |
| DELETE           | `/v1/reminders/:id`               | member                    | Cancel a scheduled reminder                                  |
| GET              | `/v1/resources`                   | signed in                 | Browse listings (`category`, `q`)                            |
| GET              | `/v1/resources/recommendations`   | member                    | Listings for one of the member's goals                       |
| GET, POST        | `/v1/concierge-cases`             | member                    | The member's help requests, or ask for a person              |
| GET              | `/v1/concierge-cases/events`      | member                    | Live updates to the member's requests (SSE)                  |
| GET              | `/v1/concierge-cases/:id`         | member                    | A request and its messages with the concierge                |
| POST             | `/v1/concierge-cases/:id/replies` | member                    | Reply to the concierge                                       |
| GET              | `/v1/concierge/events`            | concierge, admin          | Live updates to the queue and assigned cases (SSE)           |
| GET              | `/v1/concierge/cases`             | concierge, admin          | `view=queue`, `mine` or `all` (admin)                        |
| GET              | `/v1/concierge/cases/:id`         | concierge, admin          | Case detail; conversation context only for the assignee      |
| PATCH            | `/v1/concierge/cases/:id`         | concierge, admin          | Claim, release, change status or priority; admins can assign |
| POST             | `/v1/concierge/cases/:id/notes`   | concierge, admin          | Internal note, or a message the member will see              |
| GET              | `/v1/audit-events`                | admin                     | Search the audit trail                                       |
| GET, POST        | `/v1/admin/users`                 | admin                     | Staff accounts                                               |
| PATCH            | `/v1/admin/users/:id`             | admin                     | Deactivate or reactivate                                     |
| GET              | `/v1/admin/overview`              | admin                     | Operational metrics for the last 24 hours                    |
| GET              | `/v1/admin/outbox`                | admin                     | Background jobs                                              |
| POST             | `/v1/admin/outbox/:id/retry`      | admin                     | Retry a dead-lettered job                                    |
| GET, PUT, DELETE | `/v1/admin/faults[/:target]`      | admin                     | Failure drills (when enabled)                                |
| GET              | `/v1/admin/evaluations`           | admin                     | Evaluation runs                                              |
| POST             | `/v1/webhooks/sms`                | provider                  | Signed SMS delivery receipts                                 |

Unversioned: `/health/live`, `/health/ready`, `/metrics`, `/docs`.

## Streaming a turn

```bash
curl -N -X POST http://localhost:4000/v1/conversations/$CONVERSATION/messages \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: text/event-stream" \
  -H "Idempotency-Key: turn-$(uuidgen)" \
  -d '{"content":"I want to make my home safer"}'
```

```
event: message.accepted
data: {"message":{"id":"...","sender_type":"member","content":"I want to make my home safer", ...}}

event: assistant.delta
data: {"text":"Here "}

event: assistant.delta
data: {"text":"is "}

event: assistant.completed
data: {"replayed":false,"assistant_message":{...},"plan":{"status":"accepted","goals":[...],"tasks":[...],"rejected_items":0},"escalation":null,"resources":[...],"resource_disclaimer":"...","needs_clarification":false}
```

If the turn fails after the message was stored, the stream ends with `event: error` and the error body. Validation and ownership failures happen before the stream opens, so they are ordinary HTTP errors. Without `Accept: text/event-stream`, the response is the `assistant.completed` payload as JSON.

`plan.status` is one of:

| Status          | Meaning                                                                     |
| --------------- | --------------------------------------------------------------------------- |
| `accepted`      | Everything proposed was saved                                               |
| `partial`       | Some items failed validation or policy and were left out; the reply says so |
| `rejected`      | The proposal was malformed or entirely unsafe; nothing was saved            |
| `clarification` | The assistant asked a question instead of proposing                         |
| `none`          | Nothing to propose                                                          |

## Live case updates

```bash
curl -N http://localhost:4000/v1/concierge-cases/events \
  -H "Authorization: Bearer $TOKEN" \
  -H "Accept: text/event-stream"
```

```
retry: 3000

event: ready
data: {}

event: case.changed
data: {"case_id":"005ddef0-e0c3-46fa-b42e-bc888b2e6f00"}
```

Events name the case that changed, never its content. Refetch on `ready` and on each `case.changed`. Members hear about their own requests; concierges hear about the unclaimed queue and cases assigned to them; administrators hear about every case. Internal notes are not announced to the member. If the server ends the stream, reconnect: browsers' `EventSource` does this by itself.

## Replying to a concierge

```bash
curl -X POST http://localhost:4000/v1/concierge-cases/$CASE/replies \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: reply-7c41e2" \
  -d '{"body":"Thursday morning works for me."}'
```

Returns the stored message with `201`, or `200` and `idempotent-replayed: true` on a retry. `GET /v1/concierge-cases/:id` lists the thread in `messages`, oldest first, with `from` set to `member` or `concierge`, and `can_reply` turns false once the request is resolved or closed.

## Scheduling a reminder

```bash
curl -X POST http://localhost:4000/v1/reminders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: reminder-3f2a9c" \
  -d '{"task_id":"...","channel":"email","scheduled_at":"2026-11-24T15:00:00Z","note":"Bring the insurance card"}'
```

Track delivery with `GET /v1/reminders`: `status` moves through `scheduled`, `sending` and `sent` (and `delivered` for SMS once the receipt arrives), together with `attempts` and `last_error`.

## SMS delivery receipts

The gateway signs each callback with `x-aggiflow-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`, using `SMS_WEBHOOK_SECRET`. Requests with a missing, wrong or stale signature (more than five minutes old) get `401`. Each `event_id` is applied once; a repeat returns `{"received": true, "duplicate": true}` and changes nothing.
