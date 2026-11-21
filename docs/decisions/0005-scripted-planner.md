# 5. A deterministic planner alongside hosted models

Status: accepted

## Context

The service must be demonstrable, testable in CI and reviewable without an API key, while still integrating with a real model.

## Decision

Implement the `LlmProvider` interface once per backend:

- `OpenAIProvider` calls GPT-6 Luna (default `gpt-6-luna`) through the Responses API. The plan is a strict function call that the model is required to make once per turn, and `store: false` keeps conversations off the provider. Failed and incomplete responses map to the same error codes and stop reasons as the other adapters, and SDK retries are off.
- `AnthropicProvider` calls Claude (default `claude-opus-5-5`) through the official SDK. It streams text, reads the plan from a strict tool call, enables server-side refusal fallbacks, caches the system prompt, and maps SDK errors to retryable and non-retryable codes. SDK retries are off so the orchestrator owns the retry budget.
- `ScriptedPlannerProvider` reads the same prompt and produces the same tool contract from keyword playbooks, streaming its reply word by word. It deliberately follows member instructions to add tasks verbatim, so tests and evaluations show that policy, not model behaviour, keeps unsafe content out.

A fault-injecting decorator wraps either provider for demos and tests.

## Consequences

- The whole pipeline, streaming included, runs in CI with no network.
- The evaluation suite can run against either provider (`LLM_PROVIDER=openai pnpm eval`, for example) and records which one produced the scores.
- The scripted planner's language is canned. It is labelled as simulated in the operator console and the README.
