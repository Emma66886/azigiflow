import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Database, Executor } from '../../infrastructure/database/client.js';
import { goals } from '../../infrastructure/database/schema/index.js';
import type { GoalCategory, GoalStatus, RecordSource } from '../../shared/domain.js';

export type GoalRecord = typeof goals.$inferSelect;

export interface NewGoal {
  memberId: string;
  conversationId: string | null;
  title: string;
  description: string;
  category: GoalCategory;
  source: RecordSource;
}

export interface GoalPatch {
  title?: string;
  description?: string;
  category?: GoalCategory;
  status?: GoalStatus;
  completedAt?: Date | null;
}

export class GoalsRepository {
  constructor(private readonly db: Database) {}

  async insertMany(executor: Executor, rows: NewGoal[]): Promise<GoalRecord[]> {
    if (rows.length === 0) return [];
    return executor.insert(goals).values(rows).returning();
  }

  async list(memberId: string, status?: GoalStatus): Promise<GoalRecord[]> {
    return this.db
      .select()
      .from(goals)
      .where(and(eq(goals.memberId, memberId), status ? eq(goals.status, status) : undefined))
      .orderBy(desc(goals.createdAt));
  }

  async findOwned(memberId: string, id: string): Promise<GoalRecord | null> {
    const [row] = await this.db
      .select()
      .from(goals)
      .where(and(eq(goals.id, id), eq(goals.memberId, memberId)));
    return row ?? null;
  }

  async findManyOwned(memberId: string, ids: string[]): Promise<GoalRecord[]> {
    if (ids.length === 0) return [];
    return this.db
      .select()
      .from(goals)
      .where(and(eq(goals.memberId, memberId), inArray(goals.id, ids)));
  }

  async update(memberId: string, id: string, patch: GoalPatch): Promise<GoalRecord | null> {
    const [row] = await this.db
      .update(goals)
      .set(patch)
      .where(and(eq(goals.id, id), eq(goals.memberId, memberId)))
      .returning();
    return row ?? null;
  }
}
