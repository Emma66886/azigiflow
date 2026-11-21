import type { Database } from '../../infrastructure/database/client.js';
import {
  SUPPORTED_MODES,
  type FaultInjector,
  type FaultMode,
  type FaultTarget,
} from '../../infrastructure/faults/fault-injector.js';
import type { OutboxRepository } from '../../infrastructure/queue/outbox.repository.js';
import type { RequestContext } from '../../shared/context.js';
import type { OutboxStatus } from '../../shared/domain.js';
import { AppError, conflict, notFound, unprocessable } from '../../shared/errors/app-error.js';
import type { LatencyWindow } from '../../shared/observability/latency-window.js';
import type { AiRunsRepository } from '../ai-orchestrator/index.js';
import type { AuditLog } from '../audit/index.js';
import type { ConciergeService } from '../concierge/index.js';
import type { RemindersService } from '../notifications/index.js';
import type { EvaluationsRepository } from './evaluations.repository.js';

export interface OperationsDependencies {
  db: Database;
  outbox: OutboxRepository;
  aiRuns: AiRunsRepository;
  concierge: ConciergeService;
  reminders: RemindersService;
  evaluations: EvaluationsRepository;
  faults: FaultInjector;
  audit: AuditLog;
  latency: LatencyWindow;
  queueDepth: () => Promise<Record<string, number>>;
}

const WINDOW_HOURS = 24;
const ratio = (part: number, whole: number) =>
  whole === 0 ? 0 : Math.round((part / whole) * 1000) / 1000;
const roundOrNull = (value: number | null) => (value === null ? null : Math.round(Number(value)));

export class OperationsService {
  constructor(private readonly deps: OperationsDependencies) {}

  async overview() {
    const since = new Date(Date.now() - WINDOW_HOURS * 60 * 60 * 1000);
    const [llm, cases, reminders, outbox, queueDepth] = await Promise.all([
      this.deps.aiRuns.summary(since),
      this.deps.concierge.stats(since),
      this.deps.reminders.countByStatus(since),
      this.deps.outbox.countByStatus(),
      this.deps.queueDepth().catch(() => null),
    ]);

    const outcomes = Object.fromEntries(
      llm.outcomes.map((row) => [row.outcome ?? 'failed', row.count]),
    );
    const proposed = (outcomes.accepted ?? 0) + (outcomes.partial ?? 0) + (outcomes.rejected ?? 0);
    const delivered = (reminders.sent ?? 0) + (reminders.delivered ?? 0);
    const attemptedDeliveries = delivered + (reminders.failed ?? 0);

    return {
      window_hours: WINDOW_HOURS,
      generated_at: new Date().toISOString(),
      http: this.deps.latency.snapshot(),
      llm: {
        runs: llm.totals.runs,
        failure_rate: ratio(llm.totals.failed, llm.totals.runs),
        timeout_rate: ratio(llm.totals.timeouts, llm.totals.runs),
        retried_runs: llm.totals.retried,
        p50_latency_ms: roundOrNull(llm.totals.p50LatencyMs),
        p95_latency_ms: roundOrNull(llm.totals.p95LatencyMs),
        p50_first_token_ms: roundOrNull(llm.totals.p50FirstTokenMs),
        input_tokens: llm.totals.inputTokens,
        output_tokens: llm.totals.outputTokens,
        estimated_cost_usd: Math.round(llm.totals.costUsd * 10_000) / 10_000,
        models: llm.models.map((row) => ({
          provider: row.provider,
          model: row.model,
          runs: row.count,
        })),
      },
      proposals: {
        outcomes,
        rejection_rate: ratio(outcomes.rejected ?? 0, proposed),
      },
      escalations: {
        created: cases.byReason.reduce((total, row) => total + row.count, 0),
        by_reason: Object.fromEntries(cases.byReason.map((row) => [row.reason, row.count])),
        active: cases.open,
        unassigned: cases.unassigned,
        median_first_response_minutes: roundOrNull(cases.medianFirstResponseMinutes),
      },
      reminders: {
        by_status: reminders,
        delivery_success_rate: ratio(delivered, attemptedDeliveries),
      },
      queue: {
        depth: queueDepth,
        outbox,
        dead_lettered: outbox.dead_lettered ?? 0,
      },
    };
  }

  listOutbox(status: OutboxStatus | undefined, limit: number) {
    return this.deps.outbox.list({ status, limit });
  }

  async retryOutbox(context: RequestContext, id: string) {
    const existing = await this.deps.outbox.findById(id);
    if (!existing) throw notFound('job');
    if (existing.status !== 'dead_lettered') {
      throw conflict('not_dead_lettered', 'Only dead-lettered jobs can be retried.');
    }

    if (existing.eventType === 'reminder.due') {
      await this.deps.reminders.resetForRetry(String(existing.payload.reminderId));
    }
    const reset = await this.deps.outbox.resetDeadLetter(id);
    if (!reset) throw conflict('not_dead_lettered', 'This job was already retried.');

    await this.deps.audit.record(this.deps.db, context, {
      action: 'outbox.retried',
      resourceType: 'outbox_event',
      resourceId: id,
      metadata: { event_type: existing.eventType, previous_attempts: existing.attempts },
    });
    return reset;
  }

  listFaults() {
    return this.deps.faults.list();
  }

  async armFault(context: RequestContext, target: FaultTarget, mode: FaultMode, count: number) {
    this.assertFaultsEnabled();
    if (!SUPPORTED_MODES[target].includes(mode)) {
      throw unprocessable(`The ${target} adapter does not support the ${mode} fault.`, [
        { field: 'mode', message: `Supported: ${SUPPORTED_MODES[target].join(', ')}` },
      ]);
    }
    await this.deps.faults.arm(target, mode, count);
    await this.deps.audit.record(this.deps.db, context, {
      action: 'faults.armed',
      resourceType: 'fault',
      resourceId: target,
      metadata: { mode, count },
    });
    return this.deps.faults.list();
  }

  async clearFault(context: RequestContext, target: FaultTarget) {
    this.assertFaultsEnabled();
    await this.deps.faults.clear(target);
    await this.deps.audit.record(this.deps.db, context, {
      action: 'faults.cleared',
      resourceType: 'fault',
      resourceId: target,
    });
    return this.deps.faults.list();
  }

  get faultInjectionEnabled() {
    return this.deps.faults.enabled;
  }

  listEvaluations(limit: number) {
    return this.deps.evaluations.list(limit);
  }

  private assertFaultsEnabled() {
    if (!this.deps.faults.enabled) {
      throw new AppError(
        404,
        'fault_injection_disabled',
        'Fault injection is not enabled in this environment.',
      );
    }
  }
}
