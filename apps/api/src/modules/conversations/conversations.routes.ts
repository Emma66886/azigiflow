import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { errorResponses, idParams, pageMeta, pageQuery } from '../../shared/http/schemas.js';
import { contextOf } from '../../shared/http/request-context.js';
import {
  conversationSchema,
  messageSchema,
  toConversationDto,
  toMessageDto,
} from './conversations.schemas.js';
import type { ConversationsService } from './conversations.service.js';

export const conversationsRoutes: FastifyPluginAsyncZod<{
  conversations: ConversationsService;
}> = async (app, { conversations }) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', app.authorize('member'));

  app.get(
    '/conversations',
    {
      schema: {
        tags: ['Conversations'],
        summary: "List the member's conversations, most recent first",
        response: { 200: z.object({ data: z.array(conversationSchema) }), ...errorResponses },
      },
    },
    async (request) => ({
      data: (await conversations.list(contextOf(request))).map(toConversationDto),
    }),
  );

  app.post(
    '/conversations',
    {
      schema: {
        tags: ['Conversations'],
        summary: 'Start a conversation',
        body: z.object({ title: z.string().trim().max(120).optional() }).nullish(),
        response: { 201: conversationSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const conversation = await conversations.create(contextOf(request), request.body?.title);
      return reply.status(201).send(toConversationDto(conversation));
    },
  );

  app.get(
    '/conversations/:id',
    {
      schema: {
        tags: ['Conversations'],
        summary: 'Get a conversation',
        params: idParams,
        response: { 200: conversationSchema, ...errorResponses },
      },
    },
    async (request) =>
      toConversationDto(await conversations.getOwned(contextOf(request), request.params.id)),
  );

  app.delete(
    '/conversations/:id',
    {
      schema: {
        tags: ['Conversations'],
        summary: 'Permanently delete a conversation and its messages',
        params: idParams,
        response: { 204: z.null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      await conversations.delete(contextOf(request), request.params.id);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/conversations/:id/messages',
    {
      schema: {
        tags: ['Conversations'],
        summary: 'Message history, in chronological order, paginated backwards from the newest',
        params: idParams,
        querystring: pageQuery,
        response: {
          200: z.object({ data: z.array(messageSchema), page: pageMeta }),
          ...errorResponses,
        },
      },
    },
    async (request) => {
      const result = await conversations.listMessages(
        contextOf(request),
        request.params.id,
        request.query.cursor,
        request.query.limit,
      );
      return { data: result.items.map(toMessageDto), page: result.page };
    },
  );
};
