import type { NotificationChannel } from '../../shared/domain.js';

export interface FollowUpRequest {
  channel: NotificationChannel;
  scheduled_at: string;
  note: string | null;
}

/** Every asynchronous workflow, keyed by event type, with its payload shape. */
export interface OutboxEventMap {
  'reminder.due': { reminderId: string };
  'task.completed': { taskId: string; memberId: string; followUp: FollowUpRequest | null };
  'case.created': { caseId: string };
  'case.member_update': { caseId: string; noteId: string | null; status: string };
  'case.member_replied': { caseId: string; noteId: string };
}

export type OutboxEventType = keyof OutboxEventMap;

export const OUTBOX_EVENT_TYPES: OutboxEventType[] = [
  'reminder.due',
  'task.completed',
  'case.created',
  'case.member_update',
  'case.member_replied',
];
