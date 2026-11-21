import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { Database, Executor } from '../../infrastructure/database/client.js';
import { reminders, webhookReceipts } from '../../infrastructure/database/schema/index.js';
import type { NotificationChannel, ReminderKind, ReminderStatus } from '../../shared/domain.js';

export type ReminderRecord = typeof reminders.$inferSelect;

export interface NewReminder {
  memberId: string;
  taskId: string;
  kind: ReminderKind;
  channel: NotificationChannel;
  note: string | null;
  scheduledAt: Date;
  idempotencyKey: string | null;
}

export class RemindersRepository {
  constructor(private readonly db: Database) {}

  async insert(executor: Executor, row: NewReminder): Promise<ReminderRecord | null> {
    const [created] = await executor
      .insert(reminders)
      .values(row)
      .onConflictDoNothing({ target: [reminders.memberId, reminders.idempotencyKey] })
      .returning();
    return created ?? null;
  }

  async findByIdempotencyKey(memberId: string, key: string): Promise<ReminderRecord | null> {
    const [row] = await this.db
      .select()
      .from(reminders)
      .where(and(eq(reminders.memberId, memberId), eq(reminders.idempotencyKey, key)));
    return row ?? null;
  }

  async list(memberId: string, filters: { taskId?: string; statuses?: ReminderStatus[] }) {
    return this.db
      .select()
      .from(reminders)
      .where(
        and(
          eq(reminders.memberId, memberId),
          filters.taskId ? eq(reminders.taskId, filters.taskId) : undefined,
          filters.statuses?.length ? inArray(reminders.status, filters.statuses) : undefined,
        ),
      )
      .orderBy(desc(reminders.scheduledAt))
      .limit(200);
  }

  async findById(id: string): Promise<ReminderRecord | null> {
    const [row] = await this.db.select().from(reminders).where(eq(reminders.id, id));
    return row ?? null;
  }

  async findOwned(memberId: string, id: string): Promise<ReminderRecord | null> {
    const [row] = await this.db
      .select()
      .from(reminders)
      .where(and(eq(reminders.id, id), eq(reminders.memberId, memberId)));
    return row ?? null;
  }

  async cancel(executor: Executor, memberId: string, id: string): Promise<ReminderRecord | null> {
    const [row] = await executor
      .update(reminders)
      .set({ status: 'cancelled' })
      .where(
        and(
          eq(reminders.id, id),
          eq(reminders.memberId, memberId),
          eq(reminders.status, 'scheduled'),
        ),
      )
      .returning();
    return row ?? null;
  }

  async cancelScheduledForTask(
    executor: Executor,
    taskId: string,
    kind: ReminderKind,
  ): Promise<number> {
    const rows = await executor
      .update(reminders)
      .set({ status: 'cancelled' })
      .where(
        and(
          eq(reminders.taskId, taskId),
          eq(reminders.kind, kind),
          eq(reminders.status, 'scheduled'),
        ),
      )
      .returning({ id: reminders.id });
    return rows.length;
  }

  /** Moves a reminder into `sending`; returns null if it is no longer deliverable. */
  async claimForSending(id: string): Promise<ReminderRecord | null> {
    const [row] = await this.db
      .update(reminders)
      .set({ status: 'sending', attempts: sql`${reminders.attempts} + 1` })
      .where(and(eq(reminders.id, id), inArray(reminders.status, ['scheduled', 'sending'])))
      .returning();
    return row ?? null;
  }

  async markSent(id: string, providerMessageId: string) {
    await this.db
      .update(reminders)
      .set({ status: 'sent', providerMessageId, sentAt: new Date(), lastError: null })
      .where(eq(reminders.id, id));
  }

  async markRetrying(id: string, error: string) {
    await this.db
      .update(reminders)
      .set({ status: 'scheduled', lastError: error })
      .where(and(eq(reminders.id, id), eq(reminders.status, 'sending')));
  }

  async markFailed(id: string, error: string) {
    await this.db
      .update(reminders)
      .set({ status: 'failed', lastError: error })
      .where(and(eq(reminders.id, id), inArray(reminders.status, ['scheduled', 'sending'])));
  }

  async resetFailed(id: string): Promise<boolean> {
    const rows = await this.db
      .update(reminders)
      .set({ status: 'scheduled', lastError: null })
      .where(and(eq(reminders.id, id), eq(reminders.status, 'failed')))
      .returning({ id: reminders.id });
    return rows.length > 0;
  }

  /** Records a provider receipt once. Returns false when the event was already seen. */
  async recordReceipt(executor: Executor, provider: string, eventId: string): Promise<boolean> {
    const rows = await executor
      .insert(webhookReceipts)
      .values({ provider, eventId })
      .onConflictDoNothing({ target: [webhookReceipts.provider, webhookReceipts.eventId] })
      .returning({ id: webhookReceipts.id });
    return rows.length > 0;
  }

  async applyDeliveryStatus(
    executor: Executor,
    providerMessageId: string,
    status: 'delivered' | 'failed',
    error: string | null,
  ): Promise<ReminderRecord | null> {
    const [row] = await executor
      .update(reminders)
      .set(
        status === 'delivered'
          ? { status: 'delivered', deliveredAt: new Date() }
          : { status: 'failed', lastError: error ?? 'Carrier reported delivery failure' },
      )
      .where(and(eq(reminders.providerMessageId, providerMessageId), eq(reminders.status, 'sent')))
      .returning();
    return row ?? null;
  }

  async countByStatus(since: Date): Promise<Record<string, number>> {
    const rows = await this.db
      .select({ status: reminders.status, count: sql<number>`count(*)::int` })
      .from(reminders)
      .where(gte(reminders.createdAt, since))
      .groupBy(reminders.status);
    return Object.fromEntries(rows.map((row) => [row.status, row.count]));
  }
}
