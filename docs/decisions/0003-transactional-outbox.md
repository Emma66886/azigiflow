# 3. Background work through a transactional outbox

Status: accepted

## Context

Reminders, follow-ups and case notifications must happen if and only if the change that caused them commits. Writing to Postgres and Redis in the same request cannot guarantee that.

## Decision

Services write job intent to `outbox_events` in the same transaction as the business change, with a unique idempotency key per intent. A relay in the worker claims due rows with `FOR UPDATE SKIP LOCKED` and publishes them to BullMQ, using the outbox id as the job id. Job state of record stays in Postgres; BullMQ provides delivery, concurrency and backoff. Events are published when due rather than as delayed jobs, so nothing scheduled lives only in Redis.

## Consequences

- The API does not need Redis to accept work.
- Several relays and workers can run side by side.
- Handlers must be safe to run more than once, and are.
- Scheduling precision equals the relay poll interval (one second by default), which is ample for reminders.
- Delivery is at least once; see the engineering notes for where duplicates can still occur and how they are mitigated.
