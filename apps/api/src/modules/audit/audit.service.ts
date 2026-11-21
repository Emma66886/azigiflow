import { and, desc, eq, gte, lt, lte, or, type SQL } from 'drizzle-orm';
import type { Database, Executor } from '../../infrastructure/database/client.js';
import { auditEvents } from '../../infrastructure/database/schema/index.js';
import type { OperationContext } from '../../shared/context.js';
import { decodeCursor, paginate } from '../../shared/http/cursor.js';

export interface AuditEntry {
  action: string;
  resourceType: string;
  resourceId: string;
  /** Identifiers and counts only. Never member-authored content. */
  metadata?: Record<string, unknown>;
}

export interface AuditSearch {
  action?: string;
  actorId?: string;
  resourceType?: string;
  resourceId?: string;
  from?: Date;
  to?: Date;
  cursor?: string;
  limit: number;
}

export type AuditEventRecord = typeof auditEvents.$inferSelect;

export class AuditLog {
  constructor(private readonly db: Database) {}

  /** Records the event in the caller's transaction so it commits or rolls back with the change. */
  async record(executor: Executor, context: OperationContext, entry: AuditEntry) {
    await executor.insert(auditEvents).values({
      actorId: context.actor?.userId ?? null,
      actorRole: context.actor?.role ?? 'system',
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      correlationId: context.correlationId,
      metadata: entry.metadata ?? {},
    });
  }

  async search(query: AuditSearch) {
    const cursor = decodeCursor(query.cursor);
    const filters: (SQL | undefined)[] = [
      query.action ? eq(auditEvents.action, query.action) : undefined,
      query.actorId ? eq(auditEvents.actorId, query.actorId) : undefined,
      query.resourceType ? eq(auditEvents.resourceType, query.resourceType) : undefined,
      query.resourceId ? eq(auditEvents.resourceId, query.resourceId) : undefined,
      query.from ? gte(auditEvents.createdAt, query.from) : undefined,
      query.to ? lte(auditEvents.createdAt, query.to) : undefined,
      cursor
        ? or(
            lt(auditEvents.createdAt, cursor.createdAt),
            and(eq(auditEvents.createdAt, cursor.createdAt), lt(auditEvents.id, cursor.id)),
          )
        : undefined,
    ];

    const rows = await this.db
      .select()
      .from(auditEvents)
      .where(and(...filters))
      .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
      .limit(query.limit + 1);

    return paginate(rows, query.limit);
  }
}
