import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { errorResponses } from '../../shared/http/schemas.js';
import { contextOf } from '../../shared/http/request-context.js';
import type { PrivacyService } from './privacy.service.js';

export const privacyRoutes: FastifyPluginAsyncZod<{ privacy: PrivacyService }> = async (
  app,
  { privacy },
) => {
  app.addHook('onRequest', app.authenticate);

  app.get(
    '/me/export',
    {
      preHandler: app.authorize('member'),
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
      schema: {
        tags: ['Account'],
        summary: 'Download everything AggiFlow stores about you',
        response: { 200: z.record(z.string(), z.unknown()), ...errorResponses },
      },
    },
    async (request, reply) => {
      const data = await privacy.exportFor(contextOf(request));
      reply.header('content-disposition', 'attachment; filename="aggiflow-export.json"');
      reply.header('cache-control', 'no-store');
      return data;
    },
  );
};
