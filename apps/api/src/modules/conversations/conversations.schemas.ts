import { z } from 'zod';
import { SENDER_TYPES } from '../../shared/domain.js';
import { iso, timestamp } from '../../shared/http/schemas.js';
import type { ConversationSummary, MessageRecord } from './conversations.repository.js';

export const messageSchema = z
  .object({
    id: z.uuid(),
    conversation_id: z.uuid(),
    sender_type: z.enum(SENDER_TYPES),
    content: z.string(),
    reply_to_id: z.uuid().nullable(),
    client_request_id: z
      .string()
      .nullable()
      .describe('The Idempotency-Key the message was sent with, if any'),
    metadata: z.record(z.string(), z.unknown()),
    created_at: timestamp,
  })
  .meta({ id: 'Message' });

export const conversationSchema = z
  .object({
    id: z.uuid(),
    title: z.string(),
    status: z.enum(['active', 'archived']),
    last_message: z.string().nullable(),
    created_at: timestamp,
    updated_at: timestamp,
  })
  .meta({ id: 'Conversation' });

export type MessageDto = z.infer<typeof messageSchema>;

export const toMessageDto = (message: MessageRecord): MessageDto => ({
  id: message.id,
  conversation_id: message.conversationId,
  sender_type: message.senderType,
  content: message.content,
  reply_to_id: message.replyToId,
  client_request_id: message.clientRequestId,
  metadata: message.metadata,
  created_at: iso(message.createdAt),
});

export const toConversationDto = (
  conversation: Omit<ConversationSummary, 'lastMessage'> & { lastMessage?: string | null },
): z.infer<typeof conversationSchema> => ({
  id: conversation.id,
  title: conversation.title,
  status: conversation.status,
  last_message: conversation.lastMessage ?? null,
  created_at: iso(conversation.createdAt),
  updated_at: iso(conversation.updatedAt),
});
