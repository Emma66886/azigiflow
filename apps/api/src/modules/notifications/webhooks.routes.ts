import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { SIGNATURE_HEADER, verifySignature } from '../../infrastructure/sms/signature.js';
import { AppError } from '../../shared/errors/app-error.js';
import { errorEnvelopeSchema } from '../../shared/errors/error-envelope.js';
import type { RemindersService } from './reminders.service.js';

export interface WebhookRoutesOptions {
  reminders: RemindersService;
  smsWebhookSecret: string;
}

/**
 * Provider callbacks. The JSON parser is replaced in this scope only, so the
 * signature is checked against the exact bytes the provider signed.
 */
export const webhookRoutes: FastifyPluginAsyncZod<WebhookRoutesOptions> = async (
  app,
  { reminders, smsWebhookSecret },
) => {
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    request.rawBody = body as string;
    try {
      done(null, JSON.parse(body as string));
    } catch {
      done(new AppError(400, 'invalid_json', 'Body is not valid JSON.'), undefined);
    }
  });

  app.addHook('preValidation', async (request) => {
    const header = request.headers[SIGNATURE_HEADER];
    if (
      !verifySignature(
        smsWebhookSecret,
        Array.isArray(header) ? header[0] : header,
        request.rawBody ?? '',
      )
    ) {
      throw new AppError(401, 'invalid_signature', 'Webhook signature is missing or invalid.');
    }
  });

  app.post(
    '/webhooks/sms',
    {
      config: { rateLimit: false },
      schema: {
        tags: ['Webhooks'],
        summary: 'SMS delivery receipts (signed)',
        description: `Requests must carry an \`${SIGNATURE_HEADER}: t=<unix>,v1=<hmac-sha256>\` header over \`<t>.<raw body>\`. Each event_id is applied once.`,
        body: z.object({
          event_id: z.string().min(1).max(100),
          message_id: z.string().min(1).max(100),
          status: z.enum(['delivered', 'failed']),
          occurred_at: z.iso.datetime(),
          error: z.string().max(300).optional(),
        }),
        response: {
          200: z.object({ received: z.literal(true), duplicate: z.boolean() }),
          401: errorEnvelopeSchema,
          422: errorEnvelopeSchema,
        },
      },
    },
    async (request) => {
      const result = await reminders.applySmsReceipt({
        eventId: request.body.event_id,
        messageId: request.body.message_id,
        status: request.body.status,
        error: request.body.error ?? null,
      });
      return { received: true as const, duplicate: result.duplicate };
    },
  );
};
