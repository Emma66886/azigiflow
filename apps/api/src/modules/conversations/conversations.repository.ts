import { and, desc, eq, inArray, lt, ne, or, sql } from 'drizzle-orm';
import type { Database, Executor } from '../../infrastructure/database/client.js';
import { conversations, messages } from '../../infrastructure/database/schema/index.js';
import type { SenderType } from '../../shared/domain.js';
import type { Cursor } from '../../shared/http/cursor.js';

export type ConversationRecord = typeof conversations.$inferSelect;
export type MessageRecord = typeof messages.$inferSelect;
export type ConversationSummary = ConversationRecord & { lastMessage: string | null };

export interface NewAssistantMessage {
  conversationId: string;
  replyToId: string;
  senderType: Extract<SenderType, 'assistant' | 'system'>;
  content: string;
  metadata: Record<string, unknown>;
}

export class ConversationsRepository {
  constructor(private readonly db: Database) {}

  async create(memberId: string, title: string): Promise<ConversationRecord> {
    const [row] = await this.db.insert(conversations).values({ memberId, title }).returning();
    return row!;
  }

  async findOwned(memberId: string, id: string): Promise<ConversationRecord | null> {
    const [row] = await this.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.memberId, memberId)));
    return row ?? null;
  }

  async list(memberId: string, limit: number): Promise<ConversationSummary[]> {
    return this.db
      .select({
        id: conversations.id,
        memberId: conversations.memberId,
        title: conversations.title,
        status: conversations.status,
        createdAt: conversations.createdAt,
        updatedAt: conversations.updatedAt,
        lastMessage: sql<string | null>`(
          select left(${messages.content}, 160) from ${messages}
          where ${messages.conversationId} = ${conversations.id}
          order by ${messages.createdAt} desc limit 1
        )`,
      })
      .from(conversations)
      .where(eq(conversations.memberId, memberId))
      .orderBy(desc(conversations.updatedAt))
      .limit(limit);
  }

  async delete(executor: Executor, memberId: string, id: string): Promise<boolean> {
    const rows = await executor
      .delete(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.memberId, memberId)))
      .returning({ id: conversations.id });
    return rows.length > 0;
  }

  async touch(executor: Executor, id: string, title?: string) {
    await executor
      .update(conversations)
      .set({ updatedAt: new Date(), ...(title ? { title } : {}) })
      .where(eq(conversations.id, id));
  }

  /**
   * Inserts a member message, or returns the earlier one when the same
   * client request id was already used in this conversation.
   */
  async insertMemberMessage(
    conversationId: string,
    memberId: string,
    content: string,
    clientRequestId: string | null,
  ): Promise<{ message: MessageRecord; created: boolean }> {
    const [inserted] = await this.db
      .insert(messages)
      .values({
        conversationId,
        senderType: 'member',
        senderId: memberId,
        content,
        clientRequestId,
      })
      .onConflictDoNothing({ target: [messages.conversationId, messages.clientRequestId] })
      .returning();
    if (inserted) return { message: inserted, created: true };

    const [existing] = await this.db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          eq(messages.clientRequestId, clientRequestId!),
        ),
      );
    return { message: existing!, created: false };
  }

  async insertAssistantMessage(
    executor: Executor,
    message: NewAssistantMessage,
  ): Promise<MessageRecord> {
    const [row] = await executor.insert(messages).values(message).returning();
    return row!;
  }

  async findReply(messageId: string): Promise<MessageRecord | null> {
    const [row] = await this.db.select().from(messages).where(eq(messages.replyToId, messageId));
    return row ?? null;
  }

  async countMessages(conversationId: string): Promise<number> {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(messages)
      .where(eq(messages.conversationId, conversationId));
    return row?.count ?? 0;
  }

  /** Newest first, keyset-paginated. */
  async listMessages(
    conversationId: string,
    cursor: Cursor | null,
    limit: number,
  ): Promise<MessageRecord[]> {
    return this.db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          cursor
            ? or(
                lt(messages.createdAt, cursor.createdAt),
                and(eq(messages.createdAt, cursor.createdAt), lt(messages.id, cursor.id)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(limit);
  }

  async recentMessages(
    conversationId: string,
    limit: number,
    excludeId?: string,
  ): Promise<MessageRecord[]> {
    return this.db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          excludeId ? ne(messages.id, excludeId) : undefined,
        ),
      )
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(limit);
  }

  async findByIds(ids: string[]): Promise<MessageRecord[]> {
    if (ids.length === 0) return [];
    return this.db
      .select()
      .from(messages)
      .where(inArray(messages.id, ids))
      .orderBy(messages.createdAt);
  }

  async allMessagesForMember(memberId: string): Promise<MessageRecord[]> {
    return this.db
      .select({ message: messages })
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(eq(conversations.memberId, memberId))
      .orderBy(messages.createdAt)
      .then((rows) => rows.map((row) => row.message));
  }
}
