import { pgEnum } from 'drizzle-orm/pg-core';
import {
  CASE_NOTE_TYPES,
  CASE_PRIORITIES,
  CASE_REASONS,
  CASE_SOURCES,
  CASE_STATUSES,
  GOAL_CATEGORIES,
  GOAL_STATUSES,
  NOTIFICATION_CHANNELS,
  OUTBOX_STATUSES,
  RECORD_SOURCES,
  REMINDER_KINDS,
  REMINDER_STATUSES,
  SENDER_TYPES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  USER_ROLES,
  USER_STATUSES,
} from '../../../shared/domain.js';

export const userRole = pgEnum('user_role', USER_ROLES);
export const userStatus = pgEnum('user_status', USER_STATUSES);

export const notificationChannel = pgEnum('notification_channel', NOTIFICATION_CHANNELS);
export const factSource = pgEnum('fact_source', RECORD_SOURCES);
export const recordSource = pgEnum('record_source', RECORD_SOURCES);

export const conversationStatus = pgEnum('conversation_status', ['active', 'archived']);
export const senderType = pgEnum('sender_type', SENDER_TYPES);
export const aiRunStatus = pgEnum('ai_run_status', ['running', 'succeeded', 'failed']);

export const goalCategory = pgEnum('goal_category', GOAL_CATEGORIES);
export const goalStatus = pgEnum('goal_status', GOAL_STATUSES);

export const taskStatus = pgEnum('task_status', TASK_STATUSES);
export const taskPriority = pgEnum('task_priority', TASK_PRIORITIES);

export const caseReason = pgEnum('case_reason', CASE_REASONS);
export const casePriority = pgEnum('case_priority', CASE_PRIORITIES);
export const caseStatus = pgEnum('case_status', CASE_STATUSES);
export const caseSource = pgEnum('case_source', CASE_SOURCES);
export const caseNoteType = pgEnum('case_note_type', CASE_NOTE_TYPES);

export const reminderKind = pgEnum('reminder_kind', REMINDER_KINDS);
export const reminderStatus = pgEnum('reminder_status', REMINDER_STATUSES);

export const outboxStatus = pgEnum('outbox_status', OUTBOX_STATUSES);
