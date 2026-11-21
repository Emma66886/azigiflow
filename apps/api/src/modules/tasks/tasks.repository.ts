import { and, asc, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { Database, Executor } from '../../infrastructure/database/client.js';
import { tasks } from '../../infrastructure/database/schema/index.js';
import type { RecordSource, TaskPriority, TaskStatus } from '../../shared/domain.js';

export type TaskRecord = typeof tasks.$inferSelect;

export interface NewTask {
  goalId: string;
  memberId: string;
  title: string;
  description: string;
  priority: TaskPriority;
  dueAt: Date | null;
  source: RecordSource;
}

export interface TaskPatch {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  dueAt?: Date | null;
  status?: TaskStatus;
  completedAt?: Date | null;
}

export interface TaskFilters {
  statuses?: TaskStatus[];
  goalId?: string;
  dueBefore?: Date;
}

export class TasksRepository {
  constructor(private readonly db: Database) {}

  async insertMany(executor: Executor, rows: NewTask[]): Promise<TaskRecord[]> {
    if (rows.length === 0) return [];
    return executor.insert(tasks).values(rows).returning();
  }

  async list(memberId: string, filters: TaskFilters, limit: number): Promise<TaskRecord[]> {
    return this.db
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.memberId, memberId),
          filters.statuses?.length ? inArray(tasks.status, filters.statuses) : undefined,
          filters.goalId ? eq(tasks.goalId, filters.goalId) : undefined,
          filters.dueBefore ? lte(tasks.dueAt, filters.dueBefore) : undefined,
        ),
      )
      .orderBy(
        sql`${tasks.dueAt} asc nulls last`,
        sql`case ${tasks.priority} when 'high' then 0 when 'medium' then 1 else 2 end`,
        desc(tasks.createdAt),
      )
      .limit(limit);
  }

  async findOwned(memberId: string, id: string): Promise<TaskRecord | null> {
    const [row] = await this.db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, id), eq(tasks.memberId, memberId)));
    return row ?? null;
  }

  async findById(id: string): Promise<TaskRecord | null> {
    const [row] = await this.db.select().from(tasks).where(eq(tasks.id, id));
    return row ?? null;
  }

  async findManyOwned(memberId: string, ids: string[]): Promise<TaskRecord[]> {
    if (ids.length === 0) return [];
    return this.db
      .select()
      .from(tasks)
      .where(and(eq(tasks.memberId, memberId), inArray(tasks.id, ids)))
      .orderBy(asc(tasks.createdAt));
  }

  /**
   * Conditional update: when `expectedStatus` is given the row only changes if
   * it still has that status, which closes the race between two concurrent
   * transitions of the same task.
   */
  async update(
    executor: Executor,
    memberId: string,
    id: string,
    patch: TaskPatch,
    expectedStatus?: TaskStatus,
  ): Promise<TaskRecord | null> {
    const [row] = await executor
      .update(tasks)
      .set(patch)
      .where(
        and(
          eq(tasks.id, id),
          eq(tasks.memberId, memberId),
          expectedStatus ? eq(tasks.status, expectedStatus) : undefined,
        ),
      )
      .returning();
    return row ?? null;
  }

  async progressByGoal(memberId: string, goalIds: string[]) {
    if (goalIds.length === 0) return [];
    return this.db
      .select({
        goalId: tasks.goalId,
        total: sql<number>`count(*) filter (where ${tasks.status} <> 'cancelled')::int`,
        completed: sql<number>`count(*) filter (where ${tasks.status} = 'completed')::int`,
      })
      .from(tasks)
      .where(and(eq(tasks.memberId, memberId), inArray(tasks.goalId, goalIds)))
      .groupBy(tasks.goalId);
  }
}
