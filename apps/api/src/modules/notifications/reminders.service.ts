import { DeliveryError } from '../../infrastructure/delivery-error.js';
import type { Database } from '../../infrastructure/database/client.js';
import type { EmailSender } from '../../infrastructure/email/email-sender.js';
import {
  PermanentJobError,
  TransientJobError,
  type JobContext,
} from '../../infrastructure/queue/event-processor.js';
import type { OutboxEventMap } from '../../infrastructure/queue/events.js';
import type { Outbox } from '../../infrastructure/queue/outbox.js';
import type { SmsSender } from '../../infrastructure/sms/sms-sender.js';
import { systemContext, type RequestContext } from '../../shared/context.js';
import type { NotificationChannel, ReminderStatus } from '../../shared/domain.js';
import { conflict, notFound, unprocessable } from '../../shared/errors/app-error.js';
import type { Metrics } from '../../shared/observability/metrics.js';
import type { AuditLog } from '../audit/index.js';
import type { ProfilesService } from '../profiles/index.js';
import type { TasksService } from '../tasks/index.js';
import type { RemindersRepository, ReminderRecord } from './reminders.repository.js';
import { reminderEmail, reminderSms } from './templates.js';

export interface ReminderRequest {
  taskId: string;
  channel: NotificationChannel;
  scheduledAt: Date;
  note: string | null;
}

const MAX_SCHEDULE_DAYS = 365;
const PAST_TOLERANCE_MS = 60_000;

export class RemindersService {
  constructor(
    private readonly db: Database,
    private readonly repository: RemindersRepository,
    private readonly tasks: TasksService,
    private readonly profiles: ProfilesService,
    private readonly outbox: Outbox,
    private readonly audit: AuditLog,
    private readonly channels: { email: EmailSender; sms: SmsSender },
    private readonly metrics: Metrics,
    private readonly appUrl: string,
  ) {}

  async list(context: RequestContext, filters: { taskId?: string; statuses?: ReminderStatus[] }) {
    const records = await this.repository.list(context.actor.userId, filters);
    const tasks = await this.tasks.findManyOwned(context.actor.userId, [
      ...new Set(records.map((record) => record.taskId)),
    ]);
    const titles = new Map(tasks.map((task) => [task.id, task.title]));
    return records.map((record) => ({ ...record, taskTitle: titles.get(record.taskId) ?? null }));
  }

  async schedule(context: RequestContext, request: ReminderRequest, idempotencyKey: string | null) {
    const memberId = context.actor.userId;

    if (idempotencyKey) {
      const replay = await this.repository.findByIdempotencyKey(memberId, idempotencyKey);
      if (replay) return { reminder: replay, created: false };
    }

    const task = await this.tasks.getOwned(memberId, request.taskId);
    if (task.status === 'completed' || task.status === 'cancelled') {
      throw unprocessable('Reminders can only be set for open tasks.', [
        { field: 'task_id', message: `Task is ${task.status}` },
      ]);
    }
    const now = Date.now();
    const at = request.scheduledAt.getTime();
    if (at < now - PAST_TOLERANCE_MS || at > now + MAX_SCHEDULE_DAYS * 24 * 60 * 60 * 1000) {
      throw unprocessable('Choose a reminder time in the next 12 months.', [
        { field: 'scheduled_at', message: 'Must be in the future and within a year' },
      ]);
    }
    await this.profiles.assertChannelAllowed(memberId, request.channel);

    return this.db.transaction(async (tx) => {
      const created = await this.repository.insert(tx, {
        memberId,
        taskId: task.id,
        kind: 'task_due',
        channel: request.channel,
        note: request.note,
        scheduledAt: request.scheduledAt,
        idempotencyKey,
      });
      if (!created) {
        const existing = await this.repository.findByIdempotencyKey(memberId, idempotencyKey!);
        return { reminder: existing!, created: false };
      }

      await this.outbox.enqueue(tx, {
        type: 'reminder.due',
        payload: { reminderId: created.id },
        idempotencyKey: `reminder.due:${created.id}`,
        availableAt: created.scheduledAt,
        correlationId: context.correlationId,
      });
      await this.audit.record(tx, context, {
        action: 'reminder.scheduled',
        resourceType: 'reminder',
        resourceId: created.id,
        metadata: { task_id: task.id, channel: created.channel },
      });
      return { reminder: created, created: true };
    });
  }

  async cancel(context: RequestContext, id: string): Promise<ReminderRecord> {
    return this.db.transaction(async (tx) => {
      const cancelled = await this.repository.cancel(tx, context.actor.userId, id);
      if (!cancelled) {
        const existing = await this.repository.findOwned(context.actor.userId, id);
        if (!existing) throw notFound('reminder');
        throw conflict('reminder_not_cancellable', `This reminder is already ${existing.status}.`);
      }
      await this.audit.record(tx, context, {
        action: 'reminder.cancelled',
        resourceType: 'reminder',
        resourceId: id,
      });
      return cancelled;
    });
  }

  /** Worker handler for `task.completed`: retires due-date reminders and books any follow-up. */
  async handleTaskCompleted(payload: OutboxEventMap['task.completed'], job: JobContext) {
    await this.db.transaction(async (tx) => {
      const cancelled = await this.repository.cancelScheduledForTask(
        tx,
        payload.taskId,
        'task_due',
      );
      if (cancelled > 0) job.logger.info({ cancelled }, 'cancelled reminders for completed task');

      if (!payload.followUp) return;
      const followUp = await this.repository.insert(tx, {
        memberId: payload.memberId,
        taskId: payload.taskId,
        kind: 'follow_up',
        channel: payload.followUp.channel,
        note: payload.followUp.note,
        scheduledAt: new Date(payload.followUp.scheduled_at),
        idempotencyKey: `follow-up:${job.eventId}`,
      });
      if (!followUp) return;

      await this.outbox.enqueue(tx, {
        type: 'reminder.due',
        payload: { reminderId: followUp.id },
        idempotencyKey: `reminder.due:${followUp.id}`,
        availableAt: followUp.scheduledAt,
        correlationId: job.correlationId,
      });
      await this.audit.record(tx, systemContext(job.correlationId), {
        action: 'reminder.scheduled',
        resourceType: 'reminder',
        resourceId: followUp.id,
        metadata: { task_id: payload.taskId, channel: followUp.channel, kind: 'follow_up' },
      });
    });
  }

  /**
   * Worker handler for `reminder.due`. Safe to run more than once: terminal
   * reminders are skipped, and the email Message-ID is derived from the
   * reminder id so downstream systems can recognise a repeat.
   */
  async deliver(reminderId: string, job: JobContext) {
    const reminder = await this.repository.findById(reminderId);
    if (!reminder || !['scheduled', 'sending'].includes(reminder.status)) {
      job.logger.info({ status: reminder?.status ?? 'missing' }, 'reminder no longer deliverable');
      return;
    }

    const contact = await this.profiles.contactFor(reminder.memberId);
    const allowed =
      contact &&
      (reminder.channel === 'email'
        ? contact.emailOptIn
        : contact.smsOptIn && Boolean(contact.phone));
    if (!contact || !allowed) {
      await this.repository.markFailed(reminder.id, 'The member has turned this channel off');
      this.metrics.deliveries.inc({ channel: reminder.channel, outcome: 'skipped' });
      return;
    }

    const task = await this.tasks.findById(reminder.taskId);
    const claimed = await this.repository.claimForSending(reminder.id);
    if (!claimed) return;

    try {
      const taskTitle = task?.title ?? 'your task';
      const result =
        reminder.channel === 'email'
          ? await this.channels.email.send({
              to: contact.email,
              messageId: `<reminder-${reminder.id}@aggiflow.local>`,
              ...reminderEmail({
                displayName: contact.displayName,
                taskTitle,
                note: reminder.note,
                kind: reminder.kind,
                appUrl: this.appUrl,
              }),
            })
          : await this.channels.sms.send({
              to: contact.phone!,
              body: reminderSms({ taskTitle, kind: reminder.kind }),
            });

      await this.repository.markSent(reminder.id, result.providerMessageId);
      this.metrics.deliveries.inc({ channel: reminder.channel, outcome: 'sent' });
      job.logger.info({ reminderId: reminder.id, channel: reminder.channel }, 'reminder sent');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Delivery failed';
      if (error instanceof DeliveryError && !error.transient) {
        await this.repository.markFailed(reminder.id, message);
        this.metrics.deliveries.inc({ channel: reminder.channel, outcome: 'failed' });
        throw new PermanentJobError(message);
      }
      await this.repository.markRetrying(reminder.id, message);
      this.metrics.deliveries.inc({ channel: reminder.channel, outcome: 'retry' });
      throw new TransientJobError(message);
    }
  }

  async markDeadLettered(reminderId: string, reason: string) {
    await this.repository.markFailed(reminderId, `Gave up after repeated failures: ${reason}`);
  }

  countByStatus(since: Date) {
    return this.repository.countByStatus(since);
  }

  /** Operator retry: returns a failed reminder to the schedule before its event is re-queued. */
  resetForRetry(reminderId: string) {
    return this.repository.resetFailed(reminderId);
  }

  /**
   * Applies a provider delivery receipt exactly once. Duplicate webhook
   * deliveries hit the unique (provider, event_id) constraint and are ignored.
   */
  async applySmsReceipt(input: {
    eventId: string;
    messageId: string;
    status: 'delivered' | 'failed';
    error: string | null;
  }) {
    return this.db.transaction(async (tx) => {
      const firstTime = await this.repository.recordReceipt(tx, 'sms', input.eventId);
      if (!firstTime) return { duplicate: true, updated: false };
      const reminder = await this.repository.applyDeliveryStatus(
        tx,
        input.messageId,
        input.status,
        input.error,
      );
      if (reminder) {
        this.metrics.deliveries.inc({ channel: 'sms', outcome: input.status });
      }
      return { duplicate: false, updated: Boolean(reminder) };
    });
  }
}
