import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { OutboxStatus } from '../../shared/domain.js';
import type { Database } from '../database/client.js';
import { outboxEvents } from '../database/schema/index.js';

export type OutboxRecord = typeof outboxEvents.$inferSelect;

export interface DispatchableEvent {
  id: string;
  eventType: string;
  maxAttempts: number;
  correlationId: string | null;
}

export class OutboxRepository {
  constructor(private readonly db: Database) {}

  /**
   * Claims due events with SKIP LOCKED so several relays can run side by side
   * without publishing the same event twice.
   */
  async claimDue(limit: number): Promise<DispatchableEvent[]> {
    const result = await this.db.execute<{
      id: string;
      event_type: string;
      max_attempts: number;
      correlation_id: string | null;
    }>(sql`
      update ${outboxEvents}
      set status = 'dispatched', dispatched_at = now(), updated_at = now()
      where id in (
        select id from ${outboxEvents}
        where status = 'pending' and available_at <= now()
        order by available_at
        limit ${limit}
        for update skip locked
      )
      returning id, event_type, max_attempts, correlation_id
    `);

    return result.rows.map((row) => ({
      id: row.id,
      eventType: row.event_type,
      maxAttempts: row.max_attempts,
      correlationId: row.correlation_id,
    }));
  }

  async releaseClaim(id: string) {
    await this.db
      .update(outboxEvents)
      .set({ status: 'pending', dispatchedAt: null })
      .where(and(eq(outboxEvents.id, id), eq(outboxEvents.status, 'dispatched')));
  }

  /**
   * Returns claimed events to the pending pool when their queue job may have
   * been lost (relay crash between claim and publish, or Redis data loss).
   * Re-publishing is safe because the job id is the event id.
   */
  async requeueStale(olderThan: Date): Promise<number> {
    const rows = await this.db
      .update(outboxEvents)
      .set({ status: 'pending' })
      .where(
        and(
          inArray(outboxEvents.status, ['dispatched', 'retrying']),
          lt(outboxEvents.updatedAt, olderThan),
        ),
      )
      .returning({ id: outboxEvents.id });
    return rows.length;
  }

  async findById(id: string): Promise<OutboxRecord | null> {
    const [row] = await this.db.select().from(outboxEvents).where(eq(outboxEvents.id, id));
    return row ?? null;
  }

  async markCompleted(id: string, attempts: number) {
    await this.db
      .update(outboxEvents)
      .set({ status: 'completed', attempts, processedAt: new Date(), lastError: null })
      .where(eq(outboxEvents.id, id));
  }

  async markRetrying(id: string, attempts: number, error: string) {
    await this.db
      .update(outboxEvents)
      .set({ status: 'retrying', attempts, lastError: error })
      .where(eq(outboxEvents.id, id));
  }

  async markDeadLettered(id: string, attempts: number, error: string) {
    await this.db
      .update(outboxEvents)
      .set({ status: 'dead_lettered', attempts, lastError: error, processedAt: new Date() })
      .where(eq(outboxEvents.id, id));
  }

  /** Operator retry: only dead-lettered events can be returned to the queue. */
  async resetDeadLetter(id: string): Promise<OutboxRecord | null> {
    const [row] = await this.db
      .update(outboxEvents)
      .set({
        status: 'pending',
        attempts: 0,
        lastError: null,
        availableAt: new Date(),
        dispatchedAt: null,
        processedAt: null,
      })
      .where(and(eq(outboxEvents.id, id), eq(outboxEvents.status, 'dead_lettered')))
      .returning();
    return row ?? null;
  }

  async list(filters: { status?: OutboxStatus; limit: number }) {
    return this.db
      .select()
      .from(outboxEvents)
      .where(filters.status ? eq(outboxEvents.status, filters.status) : undefined)
      .orderBy(desc(outboxEvents.createdAt))
      .limit(filters.limit);
  }

  async countByStatus(): Promise<Record<string, number>> {
    const rows = await this.db
      .select({ status: outboxEvents.status, count: sql<number>`count(*)::int` })
      .from(outboxEvents)
      .groupBy(outboxEvents.status);
    return Object.fromEntries(rows.map((row) => [row.status, row.count]));
  }
}
