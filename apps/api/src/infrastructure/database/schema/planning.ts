import { index, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { createdAt, id, timestamptz, updatedAt } from './columns.js';
import { conversations } from './conversations.js';
import { goalCategory, goalStatus, recordSource, taskPriority, taskStatus } from './enums.js';
import { users } from './identity.js';

export const goals = pgTable(
  'goals',
  {
    id: id(),
    memberId: uuid('member_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id').references(() => conversations.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    category: goalCategory('category').notNull(),
    status: goalStatus('status').notNull().default('active'),
    source: recordSource('source').notNull(),
    completedAt: timestamptz('completed_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('goals_member_created_idx').on(t.memberId, t.createdAt)],
);

export const tasks = pgTable(
  'tasks',
  {
    id: id(),
    goalId: uuid('goal_id')
      .notNull()
      .references(() => goals.id, { onDelete: 'cascade' }),
    memberId: uuid('member_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    status: taskStatus('status').notNull().default('todo'),
    priority: taskPriority('priority').notNull().default('medium'),
    dueAt: timestamptz('due_at'),
    completedAt: timestamptz('completed_at'),
    source: recordSource('source').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('tasks_member_status_due_idx').on(t.memberId, t.status, t.dueAt),
    index('tasks_status_due_idx').on(t.status, t.dueAt),
    index('tasks_goal_idx').on(t.goalId),
  ],
);
