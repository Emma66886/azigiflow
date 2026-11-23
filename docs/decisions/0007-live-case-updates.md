# 7. Live case updates over Postgres LISTEN/NOTIFY and Server-Sent Events

Status: accepted

## Context

A member and their concierge exchange messages on a case. Each needs to see the other's messages, and status changes, without reloading. The client previously polled every 10 to 20 seconds, which is slow for a conversation and wasteful when nothing changes. Updates come only from the server, and the API may run as several processes.

## Decision

Every case write queues `pg_notify('concierge_case_changes', ...)` inside its own transaction. The payload holds the case id and its audience: the member (unless the change is staff-only), the concierges involved, and whether the unclaimed queue changed. Each API process keeps one dedicated connection that `LISTEN`s, opened on first use, and fans notifications out to its open Server-Sent Events streams after filtering them for each viewer. Streams carry ids only, and the browser refetches through the ordinary endpoints.

A stream sends `ready` only after `LISTEN` is active, and the client refetches on `ready`. If the listening connection drops, every stream is ended so clients reconnect and refetch.

## Consequences

- A change that rolls back is never announced, because Postgres delivers notifications on commit. This is the same guarantee the outbox relies on.
- Access rules stay in the existing endpoints; the stream cannot leak case content.
- Several API processes work without coordination, since Postgres notifies each listener. Redis stays limited to rebuildable data.
- Each API process holds one extra Postgres connection, which must be session-level: a transaction-mode pooler cannot carry `LISTEN`.
- A refetch per event costs one request per open screen per change, which suits the volume of a concierge desk. A busier system would send the changed fields, or batch events.

## Alternatives considered

- **Shorter polling.** Simple, but trades latency for load and still lags.
- **Redis pub/sub.** Publishing after commit can announce a change and then crash before, or lose one after; publishing inside the request can announce a rollback. It would also make Redis necessary for a correct UI.
- **WebSockets.** Two-way transport is not needed, since messages are sent with ordinary POSTs. SSE passes through the existing proxies, reconnects by itself in the browser, and needs no extra library.
