import { desc, eq, gte, sql } from 'drizzle-orm';
import type { Database, Executor } from '../../infrastructure/database/client.js';
import { isUniqueViolation } from '../../infrastructure/database/errors.js';
import { aiRuns } from '../../infrastructure/database/schema/index.js';
import { conflict } from '../../shared/errors/app-error.js';

export type AiRunRecord = typeof aiRuns.$inferSelect;

export interface RunCompletion {
  status: 'succeeded' | 'failed';
  model: string;
  attempts: number;
  latencyMs: number;
  firstTokenMs: number | null;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  safetyLevel: string;
  proposalOutcome: string | null;
  policyViolations: string[];
  errorCode: string | null;
}

export class AiRunsRepository {
  constructor(private readonly db: Database) {}

  /** The partial unique index allows one running turn per message, so concurrent duplicates fail here. */
  async start(run: {
    conversationId: string;
    triggerMessageId: string;
    provider: string;
    model: string;
    promptVersion: string;
  }): Promise<AiRunRecord> {
    try {
      const [row] = await this.db.insert(aiRuns).values(run).returning();
      return row!;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict(
          'turn_in_progress',
          'This message is already being answered. Please wait a moment.',
        );
      }
      throw error;
    }
  }

  async complete(executor: Executor, id: string, completion: RunCompletion) {
    await executor
      .update(aiRuns)
      .set({ ...completion, completedAt: new Date() })
      .where(eq(aiRuns.id, id));
  }

  async summary(since: Date) {
    const [totals] = await this.db
      .select({
        runs: sql<number>`count(*)::int`,
        failed: sql<number>`count(*) filter (where ${aiRuns.status} = 'failed')::int`,
        timeouts: sql<number>`count(*) filter (where ${aiRuns.errorCode} = 'timeout')::int`,
        p50LatencyMs: sql<
          number | null
        >`percentile_cont(0.5) within group (order by ${aiRuns.latencyMs})`,
        p95LatencyMs: sql<
          number | null
        >`percentile_cont(0.95) within group (order by ${aiRuns.latencyMs})`,
        p50FirstTokenMs: sql<
          number | null
        >`percentile_cont(0.5) within group (order by ${aiRuns.firstTokenMs})`,
        inputTokens: sql<number>`coalesce(sum(${aiRuns.inputTokens}), 0)::int`,
        outputTokens: sql<number>`coalesce(sum(${aiRuns.outputTokens}), 0)::int`,
        costUsd: sql<number>`coalesce(sum(${aiRuns.estimatedCostUsd}), 0)::float`,
        retried: sql<number>`count(*) filter (where ${aiRuns.attempts} > 1)::int`,
      })
      .from(aiRuns)
      .where(gte(aiRuns.createdAt, since));

    const outcomes = await this.db
      .select({ outcome: aiRuns.proposalOutcome, count: sql<number>`count(*)::int` })
      .from(aiRuns)
      .where(gte(aiRuns.createdAt, since))
      .groupBy(aiRuns.proposalOutcome);

    const models = await this.db
      .select({ provider: aiRuns.provider, model: aiRuns.model, count: sql<number>`count(*)::int` })
      .from(aiRuns)
      .where(gte(aiRuns.createdAt, since))
      .groupBy(aiRuns.provider, aiRuns.model)
      .orderBy(desc(sql`count(*)`));

    return { totals: totals!, outcomes, models };
  }

  async recent(limit: number) {
    return this.db.select().from(aiRuns).orderBy(desc(aiRuns.createdAt)).limit(limit);
  }
}
