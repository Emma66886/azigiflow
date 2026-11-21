import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toErrorResponse } from '../../shared/errors/error-handler.js';
import { errorEnvelopeSchema } from '../../shared/errors/error-envelope.js';
import { errorResponses, idempotencyHeaders, idParams } from '../../shared/http/schemas.js';
import { contextOf } from '../../shared/http/request-context.js';
import { SseStream, wantsEventStream } from '../../shared/http/sse.js';
import { turnResultSchema } from './turn.schemas.js';
import type { TurnService, TurnSink } from './turn.service.js';

const STREAM_DESCRIPTION = `Stores the member message and runs an assistant turn.

Send \`Accept: text/event-stream\` to receive Server-Sent Events:

- \`message.accepted\`: the stored member message
- \`assistant.delta\`: \`{ "text": "..." }\` chunks of the reply as they arrive
- \`assistant.completed\`: the full TurnResult, including the stored reply, which is authoritative
- \`error\`: an error envelope body; nothing in the member's plan was changed

Without that header the response is a single JSON TurnResult.

Send an \`Idempotency-Key\` header to make retries safe. Repeating a key returns the original result without creating anything new; repeating it after a failed attempt runs the turn again.`;

export const turnRoutes: FastifyPluginAsyncZod<{
  turns: TurnService;
  turnsPerMinute: number;
}> = async (app, { turns, turnsPerMinute }) => {
  app.addHook('onRequest', app.authenticate);

  app.post(
    '/conversations/:id/messages',
    {
      preHandler: app.authorize('member'),
      config: { rateLimit: { max: turnsPerMinute, timeWindow: '1 minute' } },
      schema: {
        tags: ['Conversations'],
        summary: 'Send a message and stream the assistant response',
        description: STREAM_DESCRIPTION,
        params: idParams,
        headers: idempotencyHeaders,
        body: z.object({ content: z.string().trim().min(1).max(4000) }),
        response: { 200: turnResultSchema, 503: errorEnvelopeSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const context = contextOf(request);
      const input = {
        content: request.body.content,
        clientRequestId: request.headers['idempotency-key'] ?? null,
      };

      if (!wantsEventStream(request.headers.accept)) {
        return turns.submit(context, request.params.id, input, {
          accepted: () => {},
          delta: () => {},
        });
      }

      // The stream opens only once the message is stored, so ownership and
      // validation failures still return ordinary HTTP errors.
      let stream: SseStream | null = null;
      const sink: TurnSink = {
        accepted: (message) => {
          stream = new SseStream(reply);
          stream.send('message.accepted', { message });
        },
        delta: (text) => stream?.send('assistant.delta', { text }),
      };

      try {
        const result = await turns.submit(context, request.params.id, input, sink);
        stream!.send('assistant.completed', result);
      } catch (error) {
        if (!stream) throw error;
        const { body } = toErrorResponse(error, request.id, request.log);
        (stream as SseStream).send('error', body.error);
      } finally {
        (stream as SseStream | null)?.end();
      }
      return reply;
    },
  );
};
