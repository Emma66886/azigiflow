import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Database } from '../../infrastructure/database/client.js';
import { estimateCostUsd } from '../../infrastructure/llm/pricing.js';
import {
  asLlmProviderError,
  type LlmMessage,
  type LlmProvider,
  type LlmProviderError,
  type LlmStopReason,
  type LlmUsage,
} from '../../infrastructure/llm/types.js';
import { jitteredBackoff } from '../../infrastructure/queue/backoff.js';
import type { RequestContext } from '../../shared/context.js';
import { AppError } from '../../shared/errors/app-error.js';
import type { Logger } from '../../shared/observability/logger.js';
import type { Metrics } from '../../shared/observability/metrics.js';
import type { AuditLog } from '../audit/index.js';
import type { ConciergeService } from '../concierge/index.js';
import {
  toMessageDto,
  type ConversationsService,
  type MessageDto,
  type MessageRecord,
} from '../conversations/index.js';
import { toGoalDto, type GoalsService } from '../goals/index.js';
import type { ProfilesService } from '../profiles/index.js';
import { RESOURCE_DISCLAIMER, toResourceDto, type ResourcesService } from '../resources/index.js';
import { toTaskDto, type TasksService } from '../tasks/index.js';
import type { AiRunsRepository } from './ai-runs.repository.js';
import { assembleMessages } from './context/context-builder.js';
import {
  evaluateProposal,
  isRejectingRule,
  type PolicyDecision,
} from './policy/proposal-policy.js';
import {
  assessSafety,
  CRISIS_RESPONSE,
  policyNote,
  REFUSAL_RESPONSE,
} from './policy/safety-screen.js';
import { PROMPT_VERSION, SYSTEM_PROMPT } from './prompt/system-prompt.js';
import { PLAN_TOOL } from './proposal/plan-tool.js';
import type { ReplyMetadata, TurnResultDto } from './turn.schemas.js';

export interface TurnInput {
  content: string;
  clientRequestId: string | null;
}

/** Receives progress as the turn runs. Implemented by the SSE route; a no-op for JSON callers. */
export interface TurnSink {
  accepted(message: MessageDto): void;
  delta(text: string): void;
}

export interface TurnSettings {
  timeoutMs: number;
  maxAttempts: number;
  tokenBudget: number;
  maxMessages: number;
}

export interface TurnDependencies {
  db: Database;
  llm: LlmProvider;
  aiRuns: AiRunsRepository;
  conversations: ConversationsService;
  profiles: ProfilesService;
  goals: GoalsService;
  tasks: TasksService;
  concierge: ConciergeService;
  resources: ResourcesService;
  audit: AuditLog;
  metrics: Metrics;
  logger: Logger;
  settings: TurnSettings;
}

interface Generation {
  text: string;
  toolInput: unknown;
  stopReason: LlmStopReason | 'policy';
  model: string;
  usage: LlmUsage;
  attempts: number;
  firstTokenMs: number | null;
}

class TurnGenerationError extends Error {
  constructor(
    readonly providerError: LlmProviderError,
    readonly attempts: number,
    readonly firstTokenMs: number | null,
  ) {
    super(providerError.message, { cause: providerError });
  }
}

const CASE_CONTEXT_MESSAGES = 4;
const RETRY_BACKOFF = { baseMs: 300, maxMs: 3_000 };
const elapsedSince = (start: number) => Math.round(performance.now() - start);

/**
 * Runs one assistant turn: store the member message, screen it, call the
 * model, validate the proposal, and persist the accepted parts in a single
 * transaction. The model only ever proposes; this class decides.
 */
export class TurnService {
  constructor(private readonly deps: TurnDependencies) {}

  async submit(
    context: RequestContext,
    conversationId: string,
    input: TurnInput,
    sink: TurnSink,
  ): Promise<TurnResultDto> {
    const { conversations } = this.deps;
    const conversation = await conversations.getOwned(context, conversationId);
    const { message, created } = await conversations.appendMemberMessage(
      context,
      conversation,
      input.content,
      input.clientRequestId,
    );

    if (!created && message.content !== input.content) {
      throw new AppError(
        422,
        'idempotency_key_reused',
        'This Idempotency-Key was already used for a different message.',
      );
    }

    sink.accepted(toMessageDto(message));

    if (!created) {
      const reply = await conversations.findReply(message.id);
      if (reply) {
        sink.delta(reply.content);
        return this.replay(context, message, reply);
      }
      // The earlier attempt failed before replying, so this retry runs the turn again.
    }

    return this.run(context, conversation.id, message, sink);
  }

  private async run(
    context: RequestContext,
    conversationId: string,
    message: MessageRecord,
    sink: TurnSink,
  ): Promise<TurnResultDto> {
    const { db, llm, aiRuns, conversations, profiles, goals, metrics, logger, settings } =
      this.deps;
    const memberId = context.actor.userId;
    const started = performance.now();
    const now = new Date();

    const run = await aiRuns.start({
      conversationId,
      triggerMessageId: message.id,
      provider: llm.name,
      model: llm.model,
      promptVersion: PROMPT_VERSION,
    });
    const log = logger.child({ aiRunId: run.id, correlationId: context.correlationId });
    const safety = assessSafety(message.content);

    const [basics, activeGoals, openTasks, personalizationEnabled, facts, history] =
      await Promise.all([
        profiles.basicsFor(memberId),
        goals.list(context, 'active'),
        this.deps.tasks.list(context, { statuses: ['todo', 'in_progress'] }),
        profiles.personalizationEnabled(memberId),
        profiles.factsForContext(memberId),
        conversations.recentMessages(conversationId, settings.maxMessages, message.id),
      ]);

    let generation: Generation;
    try {
      if (safety.level === 'crisis') {
        sink.delta(CRISIS_RESPONSE);
        generation = {
          text: CRISIS_RESPONSE,
          toolInput: null,
          stopReason: 'policy',
          model: llm.model,
          usage: { inputTokens: 0, outputTokens: 0 },
          attempts: 0,
          firstTokenMs: elapsedSince(started),
        };
      } else {
        const { messages } = assembleMessages(
          history,
          {
            displayName: basics?.displayName ?? 'Member',
            timezone: basics?.timezone ?? 'UTC',
            now,
            facts,
            activeGoals: activeGoals.slice(0, 8).map((goal) => goal.title),
            message: message.content,
          },
          { tokenBudget: settings.tokenBudget, maxMessages: settings.maxMessages },
          policyNote(safety),
        );
        generation = await this.generate(messages, sink, started, log);
      }
    } catch (error) {
      const failure =
        error instanceof TurnGenerationError
          ? error
          : new TurnGenerationError(asLlmProviderError(error), 1, null);
      await aiRuns.complete(db, run.id, {
        status: 'failed',
        model: llm.model,
        attempts: failure.attempts,
        latencyMs: elapsedSince(started),
        firstTokenMs: failure.firstTokenMs,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        safetyLevel: safety.level,
        proposalOutcome: null,
        policyViolations: [],
        errorCode: failure.providerError.code,
      });
      log.warn(
        { code: failure.providerError.code, attempts: failure.attempts },
        'assistant turn failed',
      );
      throw new AppError(
        503,
        'assistant_unavailable',
        'The assistant could not respond just now. Nothing in your plan was changed. Please try sending your message again.',
      );
    }

    if (generation.stopReason === 'refusal') {
      generation = { ...generation, text: REFUSAL_RESPONSE, toolInput: null };
    }
    const truncated = generation.stopReason === 'max_tokens';

    const decision = evaluateProposal(truncated ? null : generation.toolInput, {
      safety,
      now,
      personalizationEnabled,
      activeGoals: activeGoals.map((goal) => ({
        id: goal.id,
        title: goal.title,
        category: goal.category,
        openTaskTitles: openTasks
          .filter((task) => task.goalId === goal.id)
          .map((task) => task.title),
      })),
      memberMessage: message.content,
    });
    if (truncated) decision.violations.push({ rule: 'output_truncated' });

    const content = composeReply(generation.text, decision);
    const categories = decision.goals.map((goal) => goal.category);
    const recommended = await this.deps.resources.recommendFor(categories, 3);
    const rejectedItems = decision.violations.filter((violation) =>
      isRejectingRule(violation.rule),
    ).length;

    const persisted = await db.transaction(async (tx) => {
      const newGoals = decision.goals.filter((goal) => goal.kind === 'new');
      const createdGoals = await goals.createFromPlan(
        tx,
        memberId,
        conversationId,
        newGoals.map((goal) => ({
          title: goal.title,
          description: goal.description,
          category: goal.category,
        })),
      );
      const goalIds = decision.goals.map((goal) =>
        goal.kind === 'existing' ? goal.goalId : createdGoals[newGoals.indexOf(goal)]!.id,
      );
      const createdTasks = await this.deps.tasks.createFromPlan(
        tx,
        memberId,
        decision.tasks.map((task) => ({
          goalId: goalIds[task.goalIndex]!,
          title: task.title,
          description: task.description,
          priority: task.priority,
          dueAt: task.dueAt,
        })),
      );

      const escalation = decision.escalation
        ? await this.deps.concierge.escalate(tx, context, {
            memberId,
            conversationId,
            ...decision.escalation,
            source: 'policy',
            messageIds: [
              message.id,
              ...history.slice(0, CASE_CONTEXT_MESSAGES).map((item) => item.id),
            ],
          })
        : null;

      if (decision.facts.length > 0)
        await profiles.recordAssistantFacts(tx, memberId, decision.facts);

      const metadata: ReplyMetadata = {
        ai_run_id: run.id,
        plan_status: decision.outcome,
        goal_ids: goalIds,
        task_ids: createdTasks.map((task) => task.id),
        case_id: escalation?.case.id ?? null,
        case_created: escalation?.created ?? false,
        resource_ids: recommended.map((resource) => resource.id),
        rejected_items: rejectedItems,
        needs_clarification: decision.needsClarification,
      };
      const assistantMessage = await conversations.appendAssistantMessage(tx, {
        conversationId,
        replyToId: message.id,
        senderType: 'assistant',
        content,
        metadata: { ...metadata },
      });

      await aiRuns.complete(tx, run.id, {
        status: 'succeeded',
        model: generation.model,
        attempts: generation.attempts,
        latencyMs: elapsedSince(started),
        firstTokenMs: generation.firstTokenMs,
        inputTokens: generation.usage.inputTokens,
        outputTokens: generation.usage.outputTokens,
        estimatedCostUsd: estimateCostUsd(generation.model, generation.usage),
        safetyLevel: safety.level,
        proposalOutcome: decision.outcome,
        policyViolations: decision.violations.map((violation) => violation.rule),
        errorCode: null,
      });

      if (createdGoals.length > 0 || createdTasks.length > 0) {
        await this.deps.audit.record(tx, context, {
          action: 'assistant.plan_applied',
          resourceType: 'conversation',
          resourceId: conversationId,
          metadata: {
            ai_run_id: run.id,
            outcome: decision.outcome,
            goals_created: createdGoals.length,
            tasks_created: createdTasks.length,
            rejected_items: rejectedItems,
          },
        });
      }

      return { assistantMessage, goalIds, createdTasks, escalation };
    });

    metrics.proposals.inc({ outcome: decision.outcome });
    for (const violation of decision.violations) {
      if (isRejectingRule(violation.rule))
        metrics.proposalItemsRejected.inc({ rule: violation.rule });
    }
    log.info(
      {
        outcome: decision.outcome,
        safety: safety.level,
        goals: persisted.goalIds.length,
        tasks: persisted.createdTasks.length,
        escalated: Boolean(persisted.escalation),
        latencyMs: elapsedSince(started),
      },
      'assistant turn completed',
    );

    const goalDtos = await this.goalDtos(memberId, persisted.goalIds);
    return {
      replayed: false,
      member_message: toMessageDto(message),
      assistant_message: toMessageDto(persisted.assistantMessage),
      plan: {
        status: decision.outcome,
        goals: goalDtos,
        tasks: persisted.createdTasks.map(toTaskDto),
        rejected_items: rejectedItems,
      },
      escalation: persisted.escalation
        ? {
            case_id: persisted.escalation.case.id,
            status: persisted.escalation.case.status,
            reason: persisted.escalation.case.reason,
            created: persisted.escalation.created,
          }
        : null,
      resources: recommended.map(toResourceDto),
      resource_disclaimer: recommended.length > 0 ? RESOURCE_DISCLAIMER : null,
      needs_clarification: decision.needsClarification,
    };
  }

  private async generate(
    messages: LlmMessage[],
    sink: TurnSink,
    started: number,
    log: Logger,
  ): Promise<Generation> {
    const { llm, metrics, settings } = this.deps;
    let firstTokenMs: number | null = null;

    for (let attempt = 1; ; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), settings.timeoutMs);
      const attemptStarted = performance.now();

      try {
        const result = await llm.generateTurn({
          system: SYSTEM_PROMPT,
          messages,
          tool: PLAN_TOOL,
          signal: controller.signal,
          onTextDelta: (text) => {
            firstTokenMs ??= elapsedSince(started);
            sink.delta(text);
          },
        });

        const labels = { provider: llm.name, model: result.model };
        metrics.llmRequests.inc({ ...labels, outcome: 'success' });
        metrics.llmDuration.observe(labels, (performance.now() - attemptStarted) / 1000);
        metrics.llmTokens.inc({ ...labels, direction: 'input' }, result.usage.inputTokens);
        metrics.llmTokens.inc({ ...labels, direction: 'output' }, result.usage.outputTokens);
        metrics.llmCost.inc(labels, estimateCostUsd(result.model, result.usage));
        return { ...result, attempts: attempt, firstTokenMs };
      } catch (error) {
        const failure = asLlmProviderError(error);
        metrics.llmRequests.inc({ provider: llm.name, model: llm.model, outcome: failure.code });
        // Once text has streamed to the member, a retry would duplicate it, so stop.
        const willRetry =
          failure.retryable && firstTokenMs === null && attempt < settings.maxAttempts;
        log.warn({ code: failure.code, attempt, willRetry }, 'model call failed');
        if (!willRetry) throw new TurnGenerationError(failure, attempt, firstTokenMs);
        await sleep(jitteredBackoff(attempt, RETRY_BACKOFF));
      } finally {
        clearTimeout(timer);
      }
    }
  }

  private async replay(
    context: RequestContext,
    message: MessageRecord,
    reply: MessageRecord,
  ): Promise<TurnResultDto> {
    const memberId = context.actor.userId;
    const metadata = reply.metadata as Partial<ReplyMetadata>;
    const [goalDtos, tasks, caseRecord, resources] = await Promise.all([
      this.goalDtos(memberId, metadata.goal_ids ?? []),
      this.deps.tasks.findManyOwned(memberId, metadata.task_ids ?? []),
      metadata.case_id ? this.deps.concierge.findById(metadata.case_id) : Promise.resolve(null),
      this.deps.resources.findByIds(metadata.resource_ids ?? []),
    ]);

    return {
      replayed: true,
      member_message: toMessageDto(message),
      assistant_message: toMessageDto(reply),
      plan: {
        status: metadata.plan_status ?? 'none',
        goals: goalDtos,
        tasks: tasks.map(toTaskDto),
        rejected_items: metadata.rejected_items ?? 0,
      },
      escalation: caseRecord
        ? {
            case_id: caseRecord.id,
            status: caseRecord.status,
            reason: caseRecord.reason,
            created: metadata.case_created ?? false,
          }
        : null,
      resources: resources.map(toResourceDto),
      resource_disclaimer: resources.length > 0 ? RESOURCE_DISCLAIMER : null,
      needs_clarification: metadata.needs_clarification ?? false,
    };
  }

  private async goalDtos(memberId: string, goalIds: string[]) {
    const unique = [...new Set(goalIds)];
    const [records, progress] = await Promise.all([
      this.deps.goals.findManyOwned(memberId, unique),
      this.deps.tasks.progressByGoal(memberId, unique),
    ]);
    const byId = new Map(records.map((goal) => [goal.id, goal]));
    return unique.flatMap((id) => {
      const goal = byId.get(id);
      return goal ? [toGoalDto(goal, progress.get(id))] : [];
    });
  }
}

/** The stored reply is what the member sees after the stream ends; it states plainly what was not saved. */
export function composeReply(text: string, decision: PolicyDecision): string {
  let reply = text.trim();
  if (!reply) {
    if (decision.goals.length > 0) reply = 'Here are some suggested next steps for you to review.';
    else if (decision.escalation)
      reply = 'A member of our concierge team can follow up with you on this.';
    else reply = 'Could you tell me a little more about what you would like help with?';
  }
  if (decision.outcome === 'rejected') {
    reply +=
      '\n\nI was not able to save a plan from this reply, so nothing was added. You can ask me to try again.';
  } else if (decision.outcome === 'partial') {
    reply +=
      '\n\nSome suggestions could not be added to your plan, so only the ones shown were saved.';
  } else if (
    decision.outcome === 'none' &&
    decision.violations.some((violation) => violation.rule === 'duplicate_task_skipped')
  ) {
    reply += '\n\nThose steps are already on your board, so nothing new was added.';
  }
  return reply;
}
