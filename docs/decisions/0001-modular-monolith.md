# 1. A modular monolith with enforced boundaries

Status: accepted

## Context

The PRD asks for clear domain boundaries and notes that a small system with good boundaries matters more than a long feature list. The team is one person, the load is a demo, and several workflows (an assistant turn, escalation) need transactions that span several domains.

## Decision

Build one deployable Fastify application with two entry points (API and worker), organised into modules under `src/modules`. Each module exposes a public `index.ts`; nothing else in a module may be imported from outside it. Infrastructure adapters live in `src/infrastructure` and never import from modules. A unit test reads the import graph and fails the build on any violation. All wiring happens in one composition root, `src/container.ts`, with constructor injection and no DI framework.

Cross-module transactions are explicit: a service method that must take part in a caller's transaction accepts an `Executor` (the database or an open transaction) as its first argument.

## Consequences

- An assistant turn can create goals, tasks, a case, facts, a reply, run metadata, an audit event and outbox entries in one Postgres transaction, without a saga.
- Modules can be extracted later, since their surface is already explicit. The `Executor` parameters mark exactly where a transaction would have to become a message.
- Database tables are defined centrally (`infrastructure/database/schema`) for drizzle-kit, but each table has one owning module, and only that module's repository writes to it.
