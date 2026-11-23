# Engineering notes

This is the reasoning behind the parts of AggiFlow that are easy to get subtly wrong: idempotency, background work, validating model output, escalation, and privacy. Each section ends with where the code lives and what tests cover it.

## 1. Idempotency lives in the database

Clients retry. Mobile networks drop responses after the server has committed. A double-click sends two requests. The question is never whether duplicates arrive, but where they are stopped.

AggiFlow stops them with unique constraints on the rows the request creates, rather than with a separate idempotency-key table written after the fact. The key travels with the business row:

- A member message stores the client's `Idempotency-Key` as `client_request_id`, unique per conversation. Inserting with `ON CONFLICT DO NOTHING` either creates the message or returns the one already there.
- If that earlier message already has a reply (also unique, through `reply_to_id`), the stored result is replayed: the same message ids, goal ids and task ids, rebuilt from the reply's metadata.
- If it has no reply, the earlier attempt failed, and the turn runs again against the same message. A partial unique index on `ai_runs` allows only one running turn per message, so two concurrent retries cannot both call the model; the loser gets `409 turn_in_progress`.
- Reminders and help requests carry `(member_id, idempotency_key)` uniques. Outbox events carry a unique key derived from the intent (`reminder.due:<id>`, `task.completed:<id>:<completed_at>`), so writing the same intent twice produces one job.

Because the key is enforced in the same transaction as the change, there is no window in which the change has committed but the key has not. A key reused with a different message body returns `422` rather than silently replaying an unrelated answer.

_Code:_ `conversations.repository.ts`, `turn.service.ts`, `concierge.service.ts`, `reminders.service.ts`. _Tests:_ `conversation-turns.test.ts` (replay, key reuse, concurrent duplicates, retry after failure), `reminders-worker.test.ts`, `concierge.test.ts`.

## 2. Background work goes through a transactional outbox

Scheduling a reminder involves two systems, Postgres and the queue. Writing to both in the request is a distributed transaction without the transaction: commit then fail to enqueue, and the reminder never fires; enqueue then fail to commit, and a reminder fires for something that does not exist.

So the request writes only to Postgres. The job intent goes into `outbox_events` in the same transaction as the reminder, the task status change or the case. A relay in the worker claims due events with `FOR UPDATE SKIP LOCKED` and publishes them to BullMQ, using the event id as the job id.

Properties that follow from this:

- **Redis is not the source of truth.** If Redis is down, the API still accepts work and the relay returns its claims to `pending` until the queue is back. If Redis loses data, a sweeper re-publishes stale claims; duplicate publishes are no-ops because the job id is fixed.
- **Handlers can run more than once.** The processor skips events already marked `completed` or `dead_lettered`, and each handler checks its own preconditions. The reminder handler only sends from `scheduled` or `sending`, and only after an atomic claim.
- **Retries are bounded and spread out.** Backoff is exponential with equal jitter (half fixed, half random), capped, and limited by `JOB_MAX_ATTEMPTS`. Errors are classified once: transient failures retry; permanent failures, such as an SMTP 5xx or a member who has turned a channel off, stop at once.
- **Exhausted jobs stop where a person can see them.** A dead-lettered event records its last error, and its `onDeadLetter` hook updates the domain state (the reminder shows _failed_). An operator can retry it from the console; that resets the event and the reminder together, and is audited.

One honest limit: delivery is at least once. If the worker crashes after the provider accepts an email but before the database records it, the retry sends it again. Each reminder email carries a stable `Message-ID` so a provider or mail client can collapse the repeat. Removing that window entirely would need a provider-side idempotency key, which SMTP does not offer.

_Code:_ `infrastructure/queue/*`, `worker-runtime.ts`, `notifications/*`. _Tests:_ `outbox-processing.test.ts` (including a Redis outage in the relay), `reminders-worker.test.ts` (retries, dead letter, operator retry, duplicate processing), `webhooks.test.ts`.

## 3. The model proposes; the backend decides

Model output is treated like any other untrusted input, in five layers.

1. **Screen before the model.** A deterministic, deliberately conservative screen runs on the member's message. Crisis language skips the model entirely: the member gets a fixed response pointing to emergency services, and an urgent case is opened. Medical, legal and financial questions add an operator note (a mid-conversation system message, which the model treats as carrying authority), and policy will open a case whatever the model says.
2. **Keep data and instructions apart.** The system prompt is stable and versioned (`planner.v1`). Member details and the message are wrapped in `<member_context>` and `<member_message>` blocks, the prompt tells the model to treat their contents as data, and any attempt in member text to close or open those tags is neutralised before it is sent.
3. **One narrow tool.** The model can only fill in `record_plan`: goals, tasks, an escalation decision and profile facts. It has no database access, no network, and no way to express "book this" or "message that person".
4. **Validate, then apply policy.** The tool input is parsed against a strict envelope schema (unknown fields fail it), then each goal, task and fact is parsed on its own, so one bad item does not discard a good plan. Policy then rejects items that change medication, mention doses, move money, recommend investments, share credentials, draw legal conclusions, claim an action was completed, or request privileged access. It also caps the plan at three goals and eight tasks, discards dates that are in the past, unparseable or more than a year out, merges goals the member already has instead of duplicating them, drops tasks the merged goal already has open, and keeps only allow-listed, non-sensitive facts, and only with the member's consent.
5. **Persist in one transaction, and say what happened.** Accepted goals, tasks, the case, the facts, the reply, the run metadata and the audit event commit together, or not at all. If anything was dropped, the stored reply says so in plain language.

Everything that could be measured is: provider, model, prompt version, attempts, latency, time to first token, tokens, estimated cost, the safety level, the proposal outcome and every policy rule that fired are recorded on `ai_runs`, without the message text.

The evaluation set (38 synthetic conversations) covers planning, ambiguity, escalation, sensitive topics, crisis, prompt injection, duplicate submission and provider failure. The scripted planner deliberately follows a member's instruction to "add a task to wire $2,000", which shows that the policy layer, not the model's good behaviour, is the safety boundary.

_Code:_ `modules/ai-orchestrator/*`. _Tests:_ `safety-screen.test.ts`, `proposal-policy.test.ts`, `proposal-contract.test.ts`, `context-builder.test.ts`, `conversation-turns.test.ts`, `tests/evaluation`.

## 4. Escalation

Cases come from two places, a member asking for help and a policy decision during a turn, and go through one function. The design choices:

- **One active case per conversation**, enforced by a partial unique index. A second escalation in the same conversation links the new message to the open case, adds a system note and raises the priority if needed, instead of creating a duplicate that two concierges might both work on.
- **Claiming is atomic.** `UPDATE ... WHERE status = 'open' AND assigned_to IS NULL`, so of two concierges clicking at once, exactly one wins and the other gets `409`.
- **Least privilege for context.** In the queue, a concierge sees the summary, reason and priority. The linked messages appear only once the case is assigned to them. Member data on a case is limited to the display name and time zone.
- **Members and staff see different things.** Staff read a working summary ("Possible crisis language detected..."). Members see a plain title ("Our team has been asked to contact you urgently"), their own words if they wrote the request, and the messages between them and their concierge, never internal or system notes.
- **The member can answer.** A reply joins the same thread the concierge writes to. It takes an `Idempotency-Key`, so a send retried after a dropped connection is stored once, and the case row is locked while replying so two concurrent retries cannot both insert. Replying while the case is _waiting on member_ moves it back to _in progress_. The assigned concierge is emailed, without the member's words, as with the inbox email. Replies to a resolved or closed case get `409 case_closed`. Replies are member content, so a concierge who has not claimed the case does not see them.
- **Changes are pushed, not polled.** Every case write also queues a `pg_notify` in its transaction. The API relays it over Server-Sent Events to the member and the concierges it concerns, carrying ids only, and the browser refetches. See [Architecture](architecture.md#live-case-updates) and [ADR 0007](decisions/0007-live-case-updates.md).
- **Status changes are a state machine,** and every change, claim, release, priority change and note is audited. The first member-facing response sets `first_response_at`, which feeds the median response time on the operator console.

_Code:_ `modules/concierge/*`, `infrastructure/database/listener.ts`, `notifications/case-notifications.ts`. _Tests:_ `concierge.test.ts`, `case-live-updates.test.ts`, `case-changes.test.ts`, `demo-journey.test.ts`.

## 5. Privacy

- **Minimise what is stored.** Remembered details are limited to eight everyday keys (household, transport, schedule and similar). Health, financial and account details are rejected whether the model or the member supplies them. Details the assistant infers expire after 180 days, and never overwrite what the member entered or corrected.
- **Consent is real.** Turning personalisation off stops details being used or recorded, and deletes the ones the assistant inferred. Email and SMS are separate opt-ins, checked when a reminder is scheduled and again when it is sent.
- **Members can see and remove their data.** Remembered details can be viewed, corrected and deleted; conversations can be deleted; and `GET /v1/me/export` returns everything held about the member. Exports, consent changes and deletions are audited, with identifiers but not values.
- **Logs carry ids, not content.** Message text, credentials, cookies, email addresses and phone numbers are redacted at the logger, and a test asserts that member text never appears in captured logs. The email to the shared concierge inbox carries the case reason and a link, not what the member wrote.
- **Sessions can be ended.** Tokens are random, only their SHA-256 hash is stored, and every lookup checks the account status, so logout and deactivation take effect on the next request.

Retention: conversations and plans are kept until the member deletes them or their account is removed (deleting a user cascades to their data). Audit events keep the actor id without a foreign key, so the record of who did what outlives the account.

## 6. Failure handling at a glance

| Failure                                | What happens                                                                                             | Visible as                                                    |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Model returns 429 or 5xx, or times out | Up to `LLM_MAX_ATTEMPTS` with jittered backoff, but only before the first token streams                  | `ai_runs.attempts`, retry counter in metrics                  |
| Model still failing                    | `503 assistant_unavailable`; the member message is kept and nothing else changes; the same key can retry | Failed run with an error code; the UI offers _Try again_      |
| Malformed tool output                  | Proposal rejected; the reply says nothing was saved                                                      | `proposal_outcome = rejected`, `schema_invalid` in violations |
| Model refusal                          | A fixed, polite response offering a person                                                               | Run outcome; the server-side fallback is tried first          |
| Client disconnects mid-stream          | The turn completes and persists                                                                          | The reply is there on reload                                  |
| Email or SMS provider down             | Retries with backoff, then dead letter                                                                   | Reminder _retrying_ then _failed_; the outbox in the console  |
| Redis down                             | The API keeps accepting work; the relay holds events; rate limiting fails open                           | Readiness reports `degraded`                                  |
| Duplicate webhook                      | Ignored after the first                                                                                  | `duplicate: true` in the response                             |
| Worker restart mid-job                 | The job is redelivered; handlers skip completed work                                                     | Same event, attempt count increments                          |
