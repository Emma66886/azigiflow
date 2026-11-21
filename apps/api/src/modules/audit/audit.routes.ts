import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { errorResponses, iso, pageMeta, pageQuery, timestamp } from '../../shared/http/schemas.js';
import type { AuditEventRecord, AuditLog } from './audit.service.js';

const auditEventSchema = z
  .object({
    id: z.uuid(),
    actor_id: z.uuid().nullable(),
    actor_role: z.string().nullable(),
    action: z.string(),
    resource_type: z.string(),
    resource_id: z.string(),
    correlation_id: z.string().nullable(),
    metadata: z.record(z.string(), z.unknown()),
    created_at: timestamp,
  })
  .meta({ id: 'AuditEvent' });

const toDto = (event: AuditEventRecord): z.infer<typeof auditEventSchema> => ({
  id: event.id,
  actor_id: event.actorId,
  actor_role: event.actorRole,
  action: event.action,
  resource_type: event.resourceType,
  resource_id: event.resourceId,
  correlation_id: event.correlationId,
  metadata: event.metadata,
  created_at: iso(event.createdAt),
});

export const auditRoutes: FastifyPluginAsyncZod<{ audit: AuditLog }> = async (app, { audit }) => {
  app.addHook('onRequest', app.authenticate);

  app.get(
    '/audit-events',
    {
      preHandler: app.authorize('admin'),
      schema: {
        tags: ['Audit'],
        summary: 'Search audit events (operators only)',
        querystring: pageQuery.extend({
          action: z.string().max(80).optional(),
          actor_id: z.uuid().optional(),
          resource_type: z.string().max(60).optional(),
          resource_id: z.string().max(80).optional(),
          from: z.iso.datetime().optional(),
          to: z.iso.datetime().optional(),
        }),
        response: {
          200: z.object({ data: z.array(auditEventSchema), page: pageMeta }),
          ...errorResponses,
        },
      },
    },
    async (request) => {
      const { query } = request;
      const result = await audit.search({
        action: query.action,
        actorId: query.actor_id,
        resourceType: query.resource_type,
        resourceId: query.resource_id,
        from: query.from ? new Date(query.from) : undefined,
        to: query.to ? new Date(query.to) : undefined,
        cursor: query.cursor,
        limit: query.limit,
      });
      return { data: result.items.map(toDto), page: result.page };
    },
  );
};
