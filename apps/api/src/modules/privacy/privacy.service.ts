import type { Database } from '../../infrastructure/database/client.js';
import type { RequestContext } from '../../shared/context.js';
import type { AuditLog } from '../audit/index.js';
import type { ConciergeService } from '../concierge/index.js';
import type { ConversationsService } from '../conversations/index.js';
import type { GoalsService } from '../goals/index.js';
import type { RemindersService } from '../notifications/index.js';
import type { ProfilesService } from '../profiles/index.js';
import type { TasksService } from '../tasks/index.js';

export interface PrivacyDependencies {
  db: Database;
  profiles: ProfilesService;
  conversations: ConversationsService;
  goals: GoalsService;
  tasks: TasksService;
  concierge: ConciergeService;
  reminders: RemindersService;
  audit: AuditLog;
}

/** Assembles everything AggiFlow holds about a member, for a self-service export. */
export class PrivacyService {
  constructor(private readonly deps: PrivacyDependencies) {}

  async exportFor(context: RequestContext) {
    const memberId = context.actor.userId;
    const { user, profile } = await this.deps.profiles.getMe(context);
    const [facts, conversations, messages, goals, tasks, cases, reminders] = await Promise.all([
      this.deps.profiles.listFacts(context),
      this.deps.conversations.list(context, 1_000),
      this.deps.conversations.allMessagesForMember(memberId),
      this.deps.goals.list(context),
      this.deps.tasks.list(context, {}),
      this.deps.concierge.listForMember(context),
      this.deps.reminders.list(context, {}),
    ]);

    await this.deps.audit.record(this.deps.db, context, {
      action: 'member.data_exported',
      resourceType: 'user',
      resourceId: memberId,
      metadata: { conversations: conversations.length, messages: messages.length },
    });

    const { passwordHash: _passwordHash, ...account } = user;
    return {
      exported_at: new Date().toISOString(),
      account,
      profile,
      remembered_details: facts,
      conversations: conversations.map((conversation) => ({
        ...conversation,
        messages: messages
          .filter((message) => message.conversationId === conversation.id)
          .map(({ metadata: _metadata, ...message }) => message),
      })),
      goals,
      tasks,
      help_requests: cases.map(({ idempotencyKey: _key, ...record }) => record),
      reminders: reminders.map(({ idempotencyKey: _key, ...record }) => record),
    };
  }
}
