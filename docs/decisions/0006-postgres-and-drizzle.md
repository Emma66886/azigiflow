# 6. Postgres with Drizzle and generated SQL migrations

Status: accepted

## Context

The data model relies on constraints for correctness: partial unique indexes, foreign keys, `timestamptz`, arrays and keyset pagination.

## Decision

Use Postgres 16 with Drizzle ORM. Schema is declared in TypeScript; migrations are generated as plain SQL by drizzle-kit and committed. CI regenerates migrations and fails if anything changes, so schema and migrations cannot drift. Raw SQL is used where it is clearer, such as the `SKIP LOCKED` claim and percentile aggregates.

## Consequences

- Rules like "one running turn per message" and "one active case per conversation" are enforced by the database, not by check-then-insert code.
- Integration tests run against the real migrations, rebuilt from scratch on every run.
