import type { Database, Executor } from '../../infrastructure/database/client.js';
import type { Outbox } from '../../infrastructure/queue/outbox.js';
import type { OperationContext, RequestContext } from '../../shared/context.js';
import {
  CASE_PRIORITY_RANK,
  type CaseNoteType,
  type CasePriority,
  type CaseReason,
  type CaseSource,
  type CaseStatus,
} from '../../shared/domain.js';
import {
  AppError,
  conflict,
  forbidden,
  notFound,
  unprocessable,
} from '../../shared/errors/app-error.js';
import type { Metrics } from '../../shared/observability/metrics.js';
import type { AuditLog } from '../audit/index.js';
import type { ConversationsService } from '../conversations/index.js';
import type { ProfilesService } from '../profiles/index.js';
import type { UsersService } from '../users/index.js';
import { changeBetween, type CaseChangeFeed } from './case-changes.js';
import { ACTIVE_CASE_STATUSES, assertCaseTransition } from './case-state.js';
import type {
  CaseNoteRecord,
  CasePatch,
  CaseRecord,
  ConciergeRepository,
} from './concierge.repository.js';

export interface EscalationInput {
  memberId: string;
  conversationId: string | null;
  summary: string;
  reason: CaseReason;
  priority: CasePriority;
  source: CaseSource;
  messageIds: string[];
  idempotencyKey?: string | null;
}

export interface StaffCaseUpdate {
  action?: 'claim' | 'release';
  status?: CaseStatus;
  priority?: CasePriority;
  assigneeId?: string;
}

export type StaffView = 'queue' | 'mine' | 'all';

/** What the member sees: messages between them and their concierge, oldest first. */
export interface MemberThreadEntry {
  note: CaseNoteRecord;
  from: 'member' | 'concierge';
  authorName: string | null;
}

const MEMBER_THREAD_TYPES = ['member_update', 'member_reply'] as const;

const CONTEXT_MESSAGE_LIMIT = 6;
const REASON_LABELS: Record<CaseReason, string> = {
  member_request: 'Member asked for a person',
  sensitive_topic: 'Sensitive topic flagged by policy',
  crisis: 'Possible crisis language flagged by policy',
  complex_coordination: 'Needs real-world coordination',
  unsupported_request: 'Request outside what the assistant can do',
};

export class ConciergeService {
  constructor(
    private readonly db: Database,
    private readonly repository: ConciergeRepository,
    private readonly conversations: ConversationsService,
    private readonly profiles: ProfilesService,
    private readonly users: UsersService,
    private readonly outbox: Outbox,
    private readonly audit: AuditLog,
    private readonly metrics: Metrics,
    private readonly changes: CaseChangeFeed,
  ) {}

  /**
   * Opens a case, or joins the conversation's active case if one exists. Runs
   * inside the caller's transaction so a policy escalation commits atomically
   * with the assistant turn that triggered it.
   */
  async escalate(
    executor: Executor,
    context: OperationContext,
    input: EscalationInput,
  ): Promise<{ case: CaseRecord; created: boolean }> {
    if (input.idempotencyKey) {
      const replay = await this.repository.findByIdempotencyKey(
        executor,
        input.memberId,
        input.idempotencyKey,
      );
      if (replay) return { case: replay, created: false };
    }

    if (input.conversationId) {
      const active = await this.repository.findActiveForConversation(
        executor,
        input.conversationId,
      );
      if (active) {
        const joined = await this.joinActiveCase(executor, context, active, input);
        await this.changes.publish(executor, {
          caseId: joined.id,
          memberId: joined.memberId,
          memberVisible: false,
          staffIds: joined.assignedTo ? [joined.assignedTo] : [],
          queue: joined.status === 'open',
        });
        return { case: joined, created: false };
      }
    }

    const created = await this.repository.insert(executor, {
      memberId: input.memberId,
      conversationId: input.conversationId,
      summary: input.summary,
      reason: input.reason,
      priority: input.priority,
      source: input.source,
      idempotencyKey: input.idempotencyKey ?? null,
    });

    if (!created) {
      // A concurrent request won the race on one of the unique constraints.
      const existing =
        (input.idempotencyKey &&
          (await this.repository.findByIdempotencyKey(
            executor,
            input.memberId,
            input.idempotencyKey,
          ))) ||
        (input.conversationId &&
          (await this.repository.findActiveForConversation(executor, input.conversationId)));
      if (!existing)
        throw conflict('case_conflict', 'Your request could not be created. Please try again.');
      return { case: existing, created: false };
    }

    await this.repository.linkMessages(executor, created.id, input.messageIds);
    await this.repository.insertNote(executor, {
      caseId: created.id,
      authorId: null,
      noteType: 'system',
      body: `Case opened. ${REASON_LABELS[input.reason]}.`,
    });
    await this.audit.record(executor, context, {
      action: 'case.created',
      resourceType: 'concierge_case',
      resourceId: created.id,
      metadata: { reason: created.reason, priority: created.priority, source: created.source },
    });
    await this.outbox.enqueue(executor, {
      type: 'case.created',
      payload: { caseId: created.id },
      idempotencyKey: `case.created:${created.id}`,
      correlationId: context.correlationId,
    });
    await this.changes.publish(executor, {
      caseId: created.id,
      memberId: created.memberId,
      memberVisible: true,
      staffIds: [],
      queue: true,
    });
    this.metrics.escalations.inc({ reason: created.reason, source: created.source });
    return { case: created, created: true };
  }

  async requestHelp(
    context: RequestContext,
    input: { conversationId: string | null; message: string; idempotencyKey: string | null },
  ) {
    const memberId = context.actor.userId;
    let messageIds: string[] = [];
    if (input.conversationId) {
      await this.conversations.getOwned(context, input.conversationId);
      const recent = await this.conversations.recentMessages(
        input.conversationId,
        CONTEXT_MESSAGE_LIMIT,
      );
      messageIds = recent.map((message) => message.id);
    }

    return this.db.transaction((tx) =>
      this.escalate(tx, context, {
        memberId,
        conversationId: input.conversationId,
        summary: input.message.trim(),
        reason: 'member_request',
        priority: 'normal',
        source: 'member',
        messageIds,
        idempotencyKey: input.idempotencyKey,
      }),
    );
  }

  listForMember(context: RequestContext) {
    return this.repository.listForMember(context.actor.userId);
  }

  async getForMember(context: RequestContext, id: string) {
    const record = await this.repository.findById(this.db, id);
    if (!record || record.memberId !== context.actor.userId) throw notFound('help request');
    const notes = await this.repository.listNotes(id, [...MEMBER_THREAD_TYPES]);
    const people = await this.users.findManyByIds([
      ...new Set([
        ...(record.assignedTo ? [record.assignedTo] : []),
        ...notes.flatMap((note) =>
          note.noteType === 'member_update' && note.authorId ? [note.authorId] : [],
        ),
      ]),
    ]);
    const names = new Map(people.map((person) => [person.id, person.displayName]));
    const thread: MemberThreadEntry[] = notes.map((note) => ({
      note,
      from: note.noteType === 'member_reply' ? 'member' : 'concierge',
      authorName:
        note.noteType === 'member_reply' || !note.authorId
          ? null
          : (names.get(note.authorId) ?? null),
    }));
    return {
      case: record,
      thread,
      assigneeName: record.assignedTo ? (names.get(record.assignedTo) ?? null) : null,
    };
  }

  /**
   * Adds the member's reply to their case. Replying while the concierge is
   * waiting on them moves the case back to in progress. A retried request with
   * the same Idempotency-Key returns the first reply instead of adding another.
   */
  async replyAsMember(
    context: RequestContext,
    id: string,
    input: { body: string; idempotencyKey: string | null },
  ): Promise<{ entry: MemberThreadEntry; created: boolean }> {
    const memberId = context.actor.userId;
    const body = input.body.trim();

    return this.db.transaction(async (tx) => {
      // The row lock serialises replies to one case, so a concurrent retry
      // waits and then finds the first attempt's reply below.
      const record = await this.repository.lockById(tx, id);
      if (!record || record.memberId !== memberId) throw notFound('help request');

      if (input.idempotencyKey) {
        const earlier = await this.repository.findNoteByIdempotencyKey(
          tx,
          id,
          input.idempotencyKey,
        );
        if (earlier) {
          if (earlier.body !== body) {
            throw new AppError(
              422,
              'idempotency_key_reused',
              'This Idempotency-Key was already used for a different message.',
            );
          }
          return { entry: { note: earlier, from: 'member', authorName: null }, created: false };
        }
      }

      if (!ACTIVE_CASE_STATUSES.includes(record.status)) {
        throw conflict(
          'case_closed',
          'This request is closed. If you still need help, please start a new request.',
        );
      }

      const note = await this.repository.insertNote(tx, {
        caseId: id,
        authorId: memberId,
        noteType: 'member_reply',
        body,
        idempotencyKey: input.idempotencyKey,
      });
      await this.audit.record(tx, context, {
        action: 'case.member_replied',
        resourceType: 'concierge_case',
        resourceId: id,
        metadata: { note_id: note.id },
      });

      if (record.status === 'waiting_on_member') {
        await this.apply(tx, record, { status: 'in_progress' });
        await this.audit.record(tx, context, {
          action: 'case.status_changed',
          resourceType: 'concierge_case',
          resourceId: id,
          metadata: { from: record.status, to: 'in_progress', via: 'member_reply' },
        });
      }

      if (record.assignedTo) {
        await this.outbox.enqueue(tx, {
          type: 'case.member_replied',
          payload: { caseId: id, noteId: note.id },
          idempotencyKey: `case.reply:${note.id}`,
          correlationId: context.correlationId,
        });
      }
      await this.changes.publish(tx, {
        caseId: id,
        memberId,
        memberVisible: true,
        staffIds: record.assignedTo ? [record.assignedTo] : [],
        queue: false,
      });

      return { entry: { note, from: 'member', authorName: null }, created: true };
    });
  }

  async listForStaff(context: RequestContext, view: StaffView, statuses?: CaseStatus[]) {
    if (view === 'queue') return this.repository.listQueue();
    if (view === 'mine')
      return this.repository.listAssignedTo(context.actor.userId, statuses ?? ACTIVE_CASE_STATUSES);
    if (context.actor.role !== 'admin') throw forbidden();
    return this.repository.listAll(statuses);
  }

  /**
   * Concierges see the full context only for cases assigned to them. Open,
   * unclaimed cases show the summary so they can decide whether to claim.
   */
  async getForStaff(context: RequestContext, id: string) {
    const record = await this.repository.findById(this.db, id);
    if (!record) throw notFound('case');

    const isAdmin = context.actor.role === 'admin';
    const isAssignee = record.assignedTo === context.actor.userId;
    const isClaimable = record.status === 'open' && record.assignedTo === null;
    if (!isAdmin && !isAssignee && !isClaimable) throw notFound('case');

    const contextAvailable = isAdmin || isAssignee;
    const [member, assignee, notes, messageIds] = await Promise.all([
      this.profiles.basicsFor(record.memberId),
      record.assignedTo ? this.users.findById(record.assignedTo) : Promise.resolve(null),
      this.repository.listNotes(id, contextAvailable ? undefined : ['system']),
      contextAvailable ? this.repository.linkedMessageIds(id) : Promise.resolve([]),
    ]);
    const messages = contextAvailable
      ? await this.conversations.findMessagesByIds(messageIds)
      : null;
    const authors = await this.users.findManyByIds([
      ...new Set(notes.flatMap((note) => (note.authorId ? [note.authorId] : []))),
    ]);
    const authorNames = new Map(authors.map((author) => [author.id, author.displayName]));

    return {
      case: record,
      member: member ?? { displayName: 'Unknown member', timezone: 'UTC' },
      assignee: assignee ? { id: assignee.id, displayName: assignee.displayName } : null,
      notes: notes.map((note) => ({
        ...note,
        authorName: note.authorId ? (authorNames.get(note.authorId) ?? null) : null,
      })),
      messages,
      contextAvailable,
    };
  }

  async updateForStaff(
    context: RequestContext,
    id: string,
    update: StaffCaseUpdate,
  ): Promise<CaseRecord> {
    const actorId = context.actor.userId;
    const isAdmin = context.actor.role === 'admin';

    return this.db.transaction(async (tx) => {
      const before = await this.repository.findById(tx, id);
      if (!before) throw notFound('case');
      let record = before;

      if (update.action === 'claim') {
        const claimed = await this.repository.claim(tx, id, actorId);
        if (!claimed)
          throw conflict(
            'case_already_claimed',
            'Another concierge has already picked up this case.',
          );
        await this.audit.record(tx, context, {
          action: 'case.assigned',
          resourceType: 'concierge_case',
          resourceId: id,
          metadata: { assignee_id: actorId, via: 'claim' },
        });
        record = claimed;
      }

      if (update.assigneeId) {
        if (!isAdmin) throw forbidden('Only administrators can assign cases to someone else.');
        const assignee = await this.users.findById(update.assigneeId);
        if (!assignee || assignee.role !== 'concierge' || assignee.status !== 'active') {
          throw unprocessable('Cases can only be assigned to an active concierge.', [
            { field: 'assignee_id', message: 'Not an active concierge' },
          ]);
        }
        const status = record.status === 'open' ? 'assigned' : record.status;
        record = await this.apply(tx, record, { assignedTo: assignee.id, status });
        await this.audit.record(tx, context, {
          action: 'case.assigned',
          resourceType: 'concierge_case',
          resourceId: id,
          metadata: { assignee_id: assignee.id, via: 'admin' },
        });
      }

      const canManage = isAdmin || record.assignedTo === actorId;
      if ((update.action === 'release' || update.status || update.priority) && !canManage) {
        throw forbidden('Claim this case before updating it.');
      }

      if (update.action === 'release') {
        assertCaseTransition(record.status, 'open');
        record = await this.apply(tx, record, { assignedTo: null, status: 'open' });
        await this.audit.record(tx, context, {
          action: 'case.released',
          resourceType: 'concierge_case',
          resourceId: id,
        });
      }

      if (update.priority && update.priority !== record.priority) {
        const from = record.priority;
        record = await this.apply(tx, record, { priority: update.priority });
        await this.audit.record(tx, context, {
          action: 'case.priority_changed',
          resourceType: 'concierge_case',
          resourceId: id,
          metadata: { from, to: update.priority },
        });
      }

      if (update.status && update.status !== record.status) {
        const from = record.status;
        assertCaseTransition(from, update.status);
        record = await this.apply(tx, record, {
          status: update.status,
          resolvedAt: update.status === 'resolved' ? new Date() : null,
          ...(record.firstResponseAt ? {} : { firstResponseAt: new Date() }),
        });
        await this.audit.record(tx, context, {
          action: 'case.status_changed',
          resourceType: 'concierge_case',
          resourceId: id,
          metadata: { from, to: update.status },
        });
        await this.outbox.enqueue(tx, {
          type: 'case.member_update',
          payload: { caseId: id, noteId: null, status: update.status },
          idempotencyKey: `case.status:${id}:${update.status}:${record.updatedAt.getTime()}`,
          correlationId: context.correlationId,
        });
      }

      if (record !== before) await this.changes.publish(tx, changeBetween(before, record));
      return record;
    });
  }

  async addNote(
    context: RequestContext,
    id: string,
    noteType: Extract<CaseNoteType, 'internal' | 'member_update'>,
    body: string,
  ) {
    return this.db.transaction(async (tx) => {
      const record = await this.repository.findById(tx, id);
      if (!record) throw notFound('case');
      if (context.actor.role !== 'admin' && record.assignedTo !== context.actor.userId) {
        throw forbidden('Claim this case before adding notes.');
      }

      const note = await this.repository.insertNote(tx, {
        caseId: id,
        authorId: context.actor.userId,
        noteType,
        body: body.trim(),
      });

      if (noteType === 'member_update') {
        if (!record.firstResponseAt)
          await this.apply(tx, record, { firstResponseAt: note.createdAt });
        await this.outbox.enqueue(tx, {
          type: 'case.member_update',
          payload: { caseId: id, noteId: note.id, status: record.status },
          idempotencyKey: `case.note:${note.id}`,
          correlationId: context.correlationId,
        });
      }

      await this.audit.record(tx, context, {
        action: 'case.note_added',
        resourceType: 'concierge_case',
        resourceId: id,
        metadata: { note_id: note.id, note_type: noteType },
      });
      await this.changes.publish(tx, {
        caseId: id,
        memberId: record.memberId,
        memberVisible: noteType === 'member_update',
        staffIds: record.assignedTo ? [record.assignedTo] : [],
        queue: false,
      });
      return note;
    });
  }

  findById(id: string) {
    return this.repository.findById(this.db, id);
  }

  stats(since: Date) {
    return this.repository.stats(since);
  }

  findNote(noteId: string) {
    return this.repository.findNote(noteId);
  }

  private async apply(
    executor: Executor,
    record: CaseRecord,
    patch: CasePatch,
  ): Promise<CaseRecord> {
    const updated = await this.repository.update(executor, record.id, patch, record.status);
    if (!updated)
      throw conflict(
        'case_changed',
        'This case was just updated by someone else. Refresh and try again.',
      );
    return updated;
  }

  private async joinActiveCase(
    executor: Executor,
    context: OperationContext,
    active: CaseRecord,
    input: EscalationInput,
  ): Promise<CaseRecord> {
    await this.repository.linkMessages(executor, active.id, input.messageIds);
    let record = active;
    if (CASE_PRIORITY_RANK[input.priority] > CASE_PRIORITY_RANK[active.priority]) {
      record = await this.apply(executor, active, { priority: input.priority });
    }
    await this.repository.insertNote(executor, {
      caseId: active.id,
      authorId: null,
      noteType: 'system',
      body: `New message linked to this case. ${REASON_LABELS[input.reason]}.`,
    });
    await this.audit.record(executor, context, {
      action: 'case.context_added',
      resourceType: 'concierge_case',
      resourceId: active.id,
      metadata: {
        reason: input.reason,
        priority: record.priority,
        linked_messages: input.messageIds.length,
      },
    });
    return record;
  }
}
