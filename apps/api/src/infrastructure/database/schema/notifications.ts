import { index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, timestamptz, updatedAt } from './columns.js';
import { notificationChannel, reminderKind, reminderStatus } from './enums.js';
import { users } from './identity.js';
import { tasks } from './planning.js';

export const reminders = pgTable(
  'reminders',
  {
    id: id(),
    memberId: uuid('member_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    kind: reminderKind('kind').notNull().default('task_due'),
    channel: notificationChannel('channel').notNull(),
    note: text('note'),
    scheduledAt: timestamptz('scheduled_at').notNull(),
    status: reminderStatus('status').notNull().default('scheduled'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    providerMessageId: text('provider_message_id'),
    idempotencyKey: text('idempotency_key'),
    sentAt: timestamptz('sent_at'),
    deliveredAt: timestamptz('delivered_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('reminders_status_scheduled_idx').on(t.status, t.scheduledAt),
    index('reminders_member_scheduled_idx').on(t.memberId, t.scheduledAt),
    index('reminders_task_idx').on(t.taskId),
    uniqueIndex('reminders_idempotency_key').on(t.memberId, t.idempotencyKey),
    uniqueIndex('reminders_provider_message_key').on(t.providerMessageId),
  ],
);

export const webhookReceipts = pgTable(
  'webhook_receipts',
  {
    id: id(),
    provider: text('provider').notNull(),
    eventId: text('event_id').notNull(),
    receivedAt: createdAt(),
  },
  (t) => [uniqueIndex('webhook_receipts_event_key').on(t.provider, t.eventId)],
);
