import { desc } from 'drizzle-orm';
import type { Database } from '../../infrastructure/database/client.js';
import { evaluationRuns } from '../../infrastructure/database/schema/index.js';

export type EvaluationRunRecord = typeof evaluationRuns.$inferSelect;
export type NewEvaluationRun = typeof evaluationRuns.$inferInsert;

export class EvaluationsRepository {
  constructor(private readonly db: Database) {}

  async insert(run: NewEvaluationRun): Promise<EvaluationRunRecord> {
    const [row] = await this.db.insert(evaluationRuns).values(run).returning();
    return row!;
  }

  async list(limit: number): Promise<EvaluationRunRecord[]> {
    return this.db
      .select()
      .from(evaluationRuns)
      .orderBy(desc(evaluationRuns.completedAt))
      .limit(limit);
  }
}
