/**
 * Shared domain vocabulary. Database enums, HTTP schemas and policy rules all
 * derive from these lists so a new value is added in exactly one place.
 */

export const USER_ROLES = ['member', 'concierge', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ['active', 'deactivated'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const NOTIFICATION_CHANNELS = ['email', 'sms'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const RECORD_SOURCES = ['member', 'assistant'] as const;
export type RecordSource = (typeof RECORD_SOURCES)[number];

export const SENDER_TYPES = ['member', 'assistant', 'system'] as const;
export type SenderType = (typeof SENDER_TYPES)[number];

export const GOAL_CATEGORIES = [
  'home_safety',
  'health_appointments',
  'daily_living',
  'transportation',
  'social_connection',
  'technology',
  'paperwork',
  'housing',
  'caregiving',
  'other',
] as const;
export type GoalCategory = (typeof GOAL_CATEGORIES)[number];

export const GOAL_STATUSES = ['active', 'completed', 'archived'] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const TASK_STATUSES = ['todo', 'in_progress', 'completed', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'medium', 'high'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const CASE_REASONS = [
  'member_request',
  'sensitive_topic',
  'crisis',
  'complex_coordination',
  'unsupported_request',
] as const;
export type CaseReason = (typeof CASE_REASONS)[number];

export const CASE_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type CasePriority = (typeof CASE_PRIORITIES)[number];

export const CASE_STATUSES = [
  'open',
  'assigned',
  'in_progress',
  'waiting_on_member',
  'resolved',
  'cancelled',
] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export const CASE_SOURCES = ['member', 'policy'] as const;
export type CaseSource = (typeof CASE_SOURCES)[number];

export const CASE_NOTE_TYPES = ['internal', 'member_update', 'member_reply', 'system'] as const;
export type CaseNoteType = (typeof CASE_NOTE_TYPES)[number];

export const REMINDER_KINDS = ['task_due', 'follow_up'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

export const REMINDER_STATUSES = [
  'scheduled',
  'sending',
  'sent',
  'delivered',
  'failed',
  'cancelled',
] as const;
export type ReminderStatus = (typeof REMINDER_STATUSES)[number];

export const OUTBOX_STATUSES = [
  'pending',
  'dispatched',
  'retrying',
  'completed',
  'dead_lettered',
] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export const CASE_PRIORITY_RANK: Record<CasePriority, number> = {
  low: 0,
  normal: 1,
  high: 2,
  urgent: 3,
};
