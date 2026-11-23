import { sql } from 'drizzle-orm';
import { index, pgTable, primaryKey, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, timestamptz, updatedAt } from './columns.js';
import { conversations, messages } from './conversations.js';
import { caseNoteType, casePriority, caseReason, caseSource, caseStatus } from './enums.js';
import { users } from './identity.js';

export const conciergeCases = pgTable(
  'concierge_cases',
  {
    id: id(),
    memberId: uuid('member_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id').references(() => conversations.id, {
      onDelete: 'set null',
    }),
    summary: text('summary').notNull(),
    reason: caseReason('reason').notNull(),
    priority: casePriority('priority').notNull().default('normal'),
    status: caseStatus('status').notNull().default('open'),
    source: caseSource('source').notNull(),
    assignedTo: uuid('assigned_to').references(() => users.id, { onDelete: 'set null' }),
    idempotencyKey: text('idempotency_key'),
    firstResponseAt: timestamptz('first_response_at'),
    resolvedAt: timestamptz('resolved_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('concierge_cases_status_assignee_idx').on(t.status, t.assignedTo),
    index('concierge_cases_member_created_idx').on(t.memberId, t.createdAt),
    uniqueIndex('concierge_cases_idempotency_key').on(t.memberId, t.idempotencyKey),
    // At most one active case per conversation; later escalations join it.
    uniqueIndex('concierge_cases_active_conversation_key')
      .on(t.conversationId)
      .where(sql`${t.status} not in ('resolved', 'cancelled') and ${t.conversationId} is not null`),
  ],
);

export const conciergeCaseMessages = pgTable(
  'concierge_case_messages',
  {
    caseId: uuid('case_id')
      .notNull()
      .references(() => conciergeCases.id, { onDelete: 'cascade' }),
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.caseId, t.messageId] })],
);

export const caseNotes = pgTable(
  'case_notes',
  {
    id: id(),
    caseId: uuid('case_id')
      .notNull()
      .references(() => conciergeCases.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    noteType: caseNoteType('note_type').notNull(),
    body: text('body').notNull(),
    idempotencyKey: text('idempotency_key'),
    createdAt: createdAt(),
  },
  (t) => [
    index('case_notes_case_created_idx').on(t.caseId, t.createdAt),
    uniqueIndex('case_notes_idempotency_key').on(t.caseId, t.idempotencyKey),
  ],
);
