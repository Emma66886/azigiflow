# 2. The model is an untrusted proposer

Status: accepted

## Context

An assistant that can act directly is only as safe as its least careful output. The PRD sets the rule that the model may interpret and propose, while the backend validates, authorises, persists and executes.

## Decision

The model produces two things in a single streamed response: text for the member, and one call to a strict `record_plan` tool. The tool is never "executed". Its raw input is returned to the orchestrator, which:

1. parses it against a strict envelope schema,
2. parses each goal, task and fact on its own,
3. applies deterministic policy rules (content, limits, dates, duplicates, consent, forced escalation), and
4. persists what survives in one transaction.

Safety screening runs before the model, and crisis messages never reach it. The tool's JSON schema, shown to the model, is intentionally looser than the server's Zod schemas; limits are enforced by the application, not entrusted to the model. A contract test keeps the two in step.

## Consequences

- A malformed or adversarial proposal can at worst be rejected; it cannot write anything the policy does not allow.
- The policy is a pure function, which makes it cheap to unit test and to evaluate offline.
- Some useful suggestions will be rejected by conservative rules. That cost is accepted, and visible: rejected items are counted per rule in metrics, and the reply tells the member.
