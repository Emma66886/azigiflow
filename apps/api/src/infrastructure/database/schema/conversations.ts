import { sql } from 'drizzle-orm';
import {
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { createdAt, id, timestamptz, updatedAt } from './columns.js';
import { aiRunStatus, conversationStatus, senderType } from './enums.js';
import { users } from './identity.js';

export const conversations = pgTable(
  'conversations',
  {
    id: id(),
    memberId: uuid('member_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    status: conversationStatus('status').notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('conversations_member_updated_idx').on(t.memberId, t.updatedAt)],
);

export const messages = pgTable(
  'messages',
  {
    id: id(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    senderType: senderType('sender_type').notNull(),
    senderId: uuid('sender_id').references(() => users.id, { onDelete: 'set null' }),
    content: text('content').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    clientRequestId: text('client_request_id'),
    replyToId: uuid('reply_to_id').references((): AnyPgColumn => messages.id, {
      onDelete: 'cascade',
    }),
    createdAt: createdAt(),
  },
  (t) => [
    index('messages_conversation_created_idx').on(t.conversationId, t.createdAt, t.id),
    uniqueIndex('messages_client_request_key').on(t.conversationId, t.clientRequestId),
    uniqueIndex('messages_reply_to_key').on(t.replyToId),
  ],
);

export const aiRuns = pgTable(
  'ai_runs',
  {
    id: id(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    triggerMessageId: uuid('trigger_message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    promptVersion: text('prompt_version').notNull(),
    status: aiRunStatus('status').notNull().default('running'),
    attempts: integer('attempts').notNull().default(0),
    latencyMs: integer('latency_ms'),
    firstTokenMs: integer('first_token_ms'),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    estimatedCostUsd: doublePrecision('estimated_cost_usd').notNull().default(0),
    safetyLevel: text('safety_level').notNull().default('none'),
    proposalOutcome: text('proposal_outcome'),
    policyViolations: text('policy_violations').array().notNull().default([]),
    errorCode: text('error_code'),
    createdAt: createdAt(),
    completedAt: timestamptz('completed_at'),
  },
  (t) => [
    uniqueIndex('ai_runs_single_running_key')
      .on(t.triggerMessageId)
      .where(sql`${t.status} = 'running'`),
    index('ai_runs_created_idx').on(t.createdAt),
  ],
);
