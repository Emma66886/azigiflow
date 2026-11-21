import type { Database, Executor } from '../../infrastructure/database/client.js';
import type { RequestContext } from '../../shared/context.js';
import { notFound } from '../../shared/errors/app-error.js';
import { decodeCursor, paginate } from '../../shared/http/cursor.js';
import type { AuditLog } from '../audit/index.js';
import type {
  ConversationRecord,
  ConversationsRepository,
  MessageRecord,
  NewAssistantMessage,
} from './conversations.repository.js';

export const DEFAULT_TITLE = 'New conversation';
const TITLE_MAX_LENGTH = 60;

export function deriveTitle(content: string): string {
  const firstLine =
    content
      .trim()
      .split(/[\n.!?]/)[0]
      ?.trim() ?? '';
  if (firstLine.length === 0) return DEFAULT_TITLE;
  if (firstLine.length <= TITLE_MAX_LENGTH) return firstLine;
  const clipped = firstLine.slice(0, TITLE_MAX_LENGTH);
  const lastSpace = clipped.lastIndexOf(' ');
  return `${clipped.slice(0, lastSpace > 30 ? lastSpace : TITLE_MAX_LENGTH)}...`;
}

export class ConversationsService {
  constructor(
    private readonly db: Database,
    private readonly repository: ConversationsRepository,
    private readonly audit: AuditLog,
  ) {}

  list(context: RequestContext, limit = 50) {
    return this.repository.list(context.actor.userId, limit);
  }

  create(context: RequestContext, title?: string) {
    return this.repository.create(context.actor.userId, title?.trim() || DEFAULT_TITLE);
  }

  async getOwned(context: RequestContext, id: string): Promise<ConversationRecord> {
    const conversation = await this.repository.findOwned(context.actor.userId, id);
    if (!conversation) throw notFound('conversation');
    return conversation;
  }

  async delete(context: RequestContext, id: string) {
    await this.db.transaction(async (tx) => {
      const deleted = await this.repository.delete(tx, context.actor.userId, id);
      if (!deleted) throw notFound('conversation');
      await this.audit.record(tx, context, {
        action: 'conversation.deleted',
        resourceType: 'conversation',
        resourceId: id,
      });
    });
  }

  async listMessages(
    context: RequestContext,
    conversationId: string,
    cursor: string | undefined,
    limit: number,
  ) {
    await this.getOwned(context, conversationId);
    const rows = await this.repository.listMessages(
      conversationId,
      decodeCursor(cursor),
      limit + 1,
    );
    const { items, page } = paginate(rows, limit);
    return { items: items.reverse(), page };
  }

  async appendMemberMessage(
    context: RequestContext,
    conversation: ConversationRecord,
    content: string,
    clientRequestId: string | null,
  ) {
    const result = await this.repository.insertMemberMessage(
      conversation.id,
      context.actor.userId,
      content,
      clientRequestId,
    );
    if (result.created) {
      const isFirst =
        conversation.title === DEFAULT_TITLE &&
        (await this.repository.countMessages(conversation.id)) === 1;
      await this.repository.touch(
        this.db,
        conversation.id,
        isFirst ? deriveTitle(content) : undefined,
      );
    }
    return result;
  }

  findReply(messageId: string) {
    return this.repository.findReply(messageId);
  }

  async appendAssistantMessage(
    executor: Executor,
    message: NewAssistantMessage,
  ): Promise<MessageRecord> {
    const created = await this.repository.insertAssistantMessage(executor, message);
    await this.repository.touch(executor, message.conversationId);
    return created;
  }

  /** Most recent messages, newest first, optionally excluding the current turn. */
  recentMessages(conversationId: string, limit: number, excludeMessageId?: string) {
    return this.repository.recentMessages(conversationId, limit, excludeMessageId);
  }

  /** Unscoped lookup for modules that enforce their own authorization, such as concierge cases. */
  findMessagesByIds(ids: string[]) {
    return this.repository.findByIds(ids);
  }

  allMessagesForMember(memberId: string) {
    return this.repository.allMessagesForMember(memberId);
  }
}
