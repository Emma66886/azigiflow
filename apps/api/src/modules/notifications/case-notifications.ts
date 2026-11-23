import type { EmailSender } from '../../infrastructure/email/email-sender.js';
import type { JobContext } from '../../infrastructure/queue/event-processor.js';
import type { OutboxEventMap } from '../../infrastructure/queue/events.js';
import type { CaseReason } from '../../shared/domain.js';
import type { Metrics } from '../../shared/observability/metrics.js';
import type { ConciergeService } from '../concierge/index.js';
import type { ProfilesService } from '../profiles/index.js';
import type { UsersService } from '../users/index.js';
import { caseCreatedEmail, caseReplyEmail, caseUpdateEmail } from './templates.js';

const REASON_LABELS: Record<CaseReason, string> = {
  member_request: 'the member asked to speak with a person',
  sensitive_topic: 'a sensitive topic needs a qualified person',
  crisis: 'possible crisis language, contact the member promptly',
  complex_coordination: 'the member needs help coordinating a task',
  unsupported_request: 'the request is outside what the assistant can do',
};

const STATUS_LABELS: Record<string, string> = {
  open: 'Waiting for a concierge',
  assigned: 'A concierge has picked up your request',
  in_progress: 'Your concierge is working on it',
  waiting_on_member: 'Your concierge is waiting to hear from you',
  resolved: 'Resolved',
  cancelled: 'Closed',
};

export interface CaseNotificationSettings {
  conciergeInbox: string;
  appUrl: string;
}

export class CaseNotifications {
  constructor(
    private readonly concierge: ConciergeService,
    private readonly profiles: ProfilesService,
    private readonly users: UsersService,
    private readonly email: EmailSender,
    private readonly metrics: Metrics,
    private readonly settings: CaseNotificationSettings,
  ) {}

  async caseCreated(caseId: string, job: JobContext) {
    const record = await this.concierge.findById(caseId);
    if (!record) return;
    await this.email.send({
      to: this.settings.conciergeInbox,
      messageId: `<case-created-${caseId}@aggiflow.local>`,
      ...caseCreatedEmail({
        caseId,
        reasonLabel: REASON_LABELS[record.reason],
        priority: record.priority,
        appUrl: this.settings.appUrl,
      }),
    });
    this.metrics.deliveries.inc({ channel: 'email', outcome: 'sent' });
    job.logger.info({ caseId }, 'concierge team notified of new case');
  }

  async memberUpdate(payload: OutboxEventMap['case.member_update'], job: JobContext) {
    const record = await this.concierge.findById(payload.caseId);
    if (!record) return;
    const contact = await this.profiles.contactFor(record.memberId);
    if (!contact?.emailOptIn) {
      job.logger.info({ caseId: record.id }, 'member has email turned off, update not sent');
      return;
    }
    const note = payload.noteId ? await this.concierge.findNote(payload.noteId) : null;

    await this.email.send({
      to: contact.email,
      messageId: `<case-update-${job.eventId}@aggiflow.local>`,
      ...caseUpdateEmail({
        displayName: contact.displayName,
        caseId: record.id,
        statusLabel: STATUS_LABELS[payload.status] ?? payload.status,
        update: note?.body ?? null,
        appUrl: this.settings.appUrl,
      }),
    });
    this.metrics.deliveries.inc({ channel: 'email', outcome: 'sent' });
  }

  /** Tells the assigned concierge a member replied. Like the inbox email, it carries no member content. */
  async memberReplied(payload: OutboxEventMap['case.member_replied'], job: JobContext) {
    const record = await this.concierge.findById(payload.caseId);
    const assignee = record?.assignedTo ? await this.users.findById(record.assignedTo) : null;
    if (!record || !assignee || assignee.status !== 'active') {
      job.logger.info({ caseId: payload.caseId }, 'no active assignee, reply notification skipped');
      return;
    }

    await this.email.send({
      to: assignee.email,
      messageId: `<case-reply-${payload.noteId}@aggiflow.local>`,
      ...caseReplyEmail({
        displayName: assignee.displayName,
        caseId: record.id,
        appUrl: this.settings.appUrl,
      }),
    });
    this.metrics.deliveries.inc({ channel: 'email', outcome: 'sent' });
  }
}
