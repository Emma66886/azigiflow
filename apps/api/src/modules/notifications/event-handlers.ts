import { DeliveryError } from '../../infrastructure/delivery-error.js';
import {
  PermanentJobError,
  type EventHandlers,
  type JobContext,
} from '../../infrastructure/queue/event-processor.js';
import type { CaseNotifications } from './case-notifications.js';
import type { RemindersService } from './reminders.service.js';

/** Adapter errors are classified once here so every handler retries consistently. */
async function classify(work: () => Promise<void>) {
  try {
    await work();
  } catch (error) {
    if (error instanceof DeliveryError && !error.transient)
      throw new PermanentJobError(error.message);
    throw error;
  }
}

export function notificationHandlers(
  reminders: RemindersService,
  cases: CaseNotifications,
): EventHandlers {
  return {
    'reminder.due': {
      handle: (payload, job: JobContext) => reminders.deliver(payload.reminderId, job),
      onDeadLetter: (payload, reason) => reminders.markDeadLettered(payload.reminderId, reason),
    },
    'task.completed': {
      handle: (payload, job) => reminders.handleTaskCompleted(payload, job),
    },
    'case.created': {
      handle: (payload, job) => classify(() => cases.caseCreated(payload.caseId, job)),
    },
    'case.member_update': {
      handle: (payload, job) => classify(() => cases.memberUpdate(payload, job)),
    },
    'case.member_replied': {
      handle: (payload, job) => classify(() => cases.memberReplied(payload, job)),
    },
  };
}
