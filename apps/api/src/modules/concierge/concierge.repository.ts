import { and, asc, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import type { Database, Executor } from '../../infrastructure/database/client.js';
import {
  caseNotes,
  conciergeCaseMessages,
  conciergeCases,
} from '../../infrastructure/database/schema/index.js';
import type {
  CaseNoteType,
  CasePriority,
  CaseReason,
  CaseSource,
  CaseStatus,
} from '../../shared/domain.js';
import { ACTIVE_CASE_STATUSES } from './case-state.js';

export type CaseRecord = typeof conciergeCases.$inferSelect;
export type CaseNoteRecord = typeof caseNotes.$inferSelect;

export interface NewCase {
  memberId: string;
  conversationId: string | null;
  summary: string;
  reason: CaseReason;
  priority: CasePriority;
  source: CaseSource;
  idempotencyKey: string | null;
}

export interface CasePatch {
  status?: CaseStatus;
  priority?: CasePriority;
  assignedTo?: string | null;
  firstResponseAt?: Date;
  resolvedAt?: Date | null;
}

const priorityOrder = sql`case ${conciergeCases.priority} when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end`;

export class ConciergeRepository {
  constructor(private readonly db: Database) {}

  /** Returns null when a unique constraint (idempotency key or active case) already holds. */
  async insert(executor: Executor, row: NewCase): Promise<CaseRecord | null> {
    const [created] = await executor
      .insert(conciergeCases)
      .values(row)
      .onConflictDoNothing()
      .returning();
    return created ?? null;
  }

  async findById(executor: Executor, id: string): Promise<CaseRecord | null> {
    const [row] = await executor.select().from(conciergeCases).where(eq(conciergeCases.id, id));
    return row ?? null;
  }

  async lockById(executor: Executor, id: string): Promise<CaseRecord | null> {
    const [row] = await executor
      .select()
      .from(conciergeCases)
      .where(eq(conciergeCases.id, id))
      .for('update');
    return row ?? null;
  }

  async findByIdempotencyKey(
    executor: Executor,
    memberId: string,
    key: string,
  ): Promise<CaseRecord | null> {
    const [row] = await executor
      .select()
      .from(conciergeCases)
      .where(and(eq(conciergeCases.memberId, memberId), eq(conciergeCases.idempotencyKey, key)));
    return row ?? null;
  }

  async findActiveForConversation(
    executor: Executor,
    conversationId: string,
  ): Promise<CaseRecord | null> {
    const [row] = await executor
      .select()
      .from(conciergeCases)
      .where(
        and(
          eq(conciergeCases.conversationId, conversationId),
          inArray(conciergeCases.status, ACTIVE_CASE_STATUSES),
        ),
      )
      .for('update');
    return row ?? null;
  }

  async linkMessages(executor: Executor, caseId: string, messageIds: string[]) {
    if (messageIds.length === 0) return;
    await executor
      .insert(conciergeCaseMessages)
      .values(messageIds.map((messageId) => ({ caseId, messageId })))
      .onConflictDoNothing();
  }

  async linkedMessageIds(caseId: string): Promise<string[]> {
    const rows = await this.db
      .select({ messageId: conciergeCaseMessages.messageId })
      .from(conciergeCaseMessages)
      .where(eq(conciergeCaseMessages.caseId, caseId));
    return rows.map((row) => row.messageId);
  }

  async listForMember(memberId: string): Promise<CaseRecord[]> {
    return this.db
      .select()
      .from(conciergeCases)
      .where(eq(conciergeCases.memberId, memberId))
      .orderBy(desc(conciergeCases.createdAt));
  }

  async listQueue(): Promise<CaseRecord[]> {
    return this.db
      .select()
      .from(conciergeCases)
      .where(and(eq(conciergeCases.status, 'open'), isNull(conciergeCases.assignedTo)))
      .orderBy(priorityOrder, asc(conciergeCases.createdAt));
  }

  async listAssignedTo(userId: string, statuses?: CaseStatus[]): Promise<CaseRecord[]> {
    return this.db
      .select()
      .from(conciergeCases)
      .where(
        and(
          eq(conciergeCases.assignedTo, userId),
          statuses?.length ? inArray(conciergeCases.status, statuses) : undefined,
        ),
      )
      .orderBy(priorityOrder, desc(conciergeCases.updatedAt));
  }

  async listAll(statuses?: CaseStatus[]): Promise<CaseRecord[]> {
    return this.db
      .select()
      .from(conciergeCases)
      .where(statuses?.length ? inArray(conciergeCases.status, statuses) : undefined)
      .orderBy(priorityOrder, desc(conciergeCases.updatedAt))
      .limit(200);
  }

  /** Atomic claim: succeeds only while the case is still open and unassigned. */
  async claim(executor: Executor, id: string, conciergeId: string): Promise<CaseRecord | null> {
    const [row] = await executor
      .update(conciergeCases)
      .set({ assignedTo: conciergeId, status: 'assigned' })
      .where(
        and(
          eq(conciergeCases.id, id),
          eq(conciergeCases.status, 'open'),
          isNull(conciergeCases.assignedTo),
        ),
      )
      .returning();
    return row ?? null;
  }

  async update(
    executor: Executor,
    id: string,
    patch: CasePatch,
    expectedStatus: CaseStatus,
  ): Promise<CaseRecord | null> {
    const [row] = await executor
      .update(conciergeCases)
      .set(patch)
      .where(and(eq(conciergeCases.id, id), eq(conciergeCases.status, expectedStatus)))
      .returning();
    return row ?? null;
  }

  async insertNote(
    executor: Executor,
    note: {
      caseId: string;
      authorId: string | null;
      noteType: CaseNoteType;
      body: string;
      idempotencyKey?: string | null;
    },
  ): Promise<CaseNoteRecord> {
    const [row] = await executor.insert(caseNotes).values(note).returning();
    return row!;
  }

  async listNotes(caseId: string, types?: CaseNoteType[]): Promise<CaseNoteRecord[]> {
    return this.db
      .select()
      .from(caseNotes)
      .where(
        and(
          eq(caseNotes.caseId, caseId),
          types?.length ? inArray(caseNotes.noteType, types) : undefined,
        ),
      )
      .orderBy(asc(caseNotes.createdAt));
  }

  async findNoteByIdempotencyKey(
    executor: Executor,
    caseId: string,
    key: string,
  ): Promise<CaseNoteRecord | null> {
    const [row] = await executor
      .select()
      .from(caseNotes)
      .where(and(eq(caseNotes.caseId, caseId), eq(caseNotes.idempotencyKey, key)));
    return row ?? null;
  }

  async findNote(noteId: string): Promise<CaseNoteRecord | null> {
    const [row] = await this.db.select().from(caseNotes).where(eq(caseNotes.id, noteId));
    return row ?? null;
  }

  async stats(since: Date) {
    const byReason = await this.db
      .select({ reason: conciergeCases.reason, count: sql<number>`count(*)::int` })
      .from(conciergeCases)
      .where(gte(conciergeCases.createdAt, since))
      .groupBy(conciergeCases.reason);

    const [summary] = await this.db
      .select({
        open: sql<number>`count(*) filter (where ${conciergeCases.status} in ('open', 'assigned', 'in_progress', 'waiting_on_member'))::int`,
        unassigned: sql<number>`count(*) filter (where ${conciergeCases.status} = 'open')::int`,
        medianFirstResponseMinutes: sql<number | null>`percentile_cont(0.5) within group (
          order by extract(epoch from (${conciergeCases.firstResponseAt} - ${conciergeCases.createdAt})) / 60
        ) filter (where ${conciergeCases.firstResponseAt} is not null)`,
      })
      .from(conciergeCases);

    return { byReason, ...summary! };
  }
}
