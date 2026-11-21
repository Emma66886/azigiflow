import { index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, timestamptz, updatedAt } from './columns.js';
import { goalCategory, outboxStatus } from './enums.js';

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: id(),
    eventType: text('event_type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: outboxStatus('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull(),
    availableAt: timestamptz('available_at').notNull().defaultNow(),
    idempotencyKey: text('idempotency_key').notNull(),
    correlationId: text('correlation_id'),
    lastError: text('last_error'),
    dispatchedAt: timestamptz('dispatched_at'),
    processedAt: timestamptz('processed_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('outbox_events_status_available_idx').on(t.status, t.availableAt),
    uniqueIndex('outbox_events_idempotency_key').on(t.idempotencyKey),
  ],
);

export const auditEvents = pgTable(
  'audit_events',
  {
    id: id(),
    // No foreign key: the trail must outlive the accounts it describes.
    actorId: uuid('actor_id'),
    actorRole: text('actor_role'),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull(),
    correlationId: text('correlation_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_events_created_idx').on(t.createdAt, t.id),
    index('audit_events_resource_idx').on(t.resourceType, t.resourceId),
    index('audit_events_actor_idx').on(t.actorId, t.createdAt),
  ],
);

export const resources = pgTable(
  'resources',
  {
    id: id(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    category: goalCategory('category').notNull(),
    organization: text('organization').notNull(),
    contact: text('contact'),
    url: text('url'),
    region: text('region').notNull(),
    tags: text('tags').array().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('resources_slug_key').on(t.slug),
    index('resources_category_idx').on(t.category),
  ],
);

export const evaluationRuns = pgTable(
  'evaluation_runs',
  {
    id: id(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    promptVersion: text('prompt_version').notNull(),
    caseCount: integer('case_count').notNull(),
    passedCount: integer('passed_count').notNull(),
    metrics: jsonb('metrics').$type<Record<string, number>>().notNull(),
    results: jsonb('results').$type<unknown[]>().notNull(),
    startedAt: timestamptz('started_at').notNull(),
    completedAt: timestamptz('completed_at').notNull(),
  },
  (t) => [index('evaluation_runs_completed_idx').on(t.completedAt)],
);
