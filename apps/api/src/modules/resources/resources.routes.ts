import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { GOAL_CATEGORIES } from '../../shared/domain.js';
import { errorResponses } from '../../shared/http/schemas.js';
import { contextOf } from '../../shared/http/request-context.js';
import type { GoalsService } from '../goals/index.js';
import {
  RESOURCE_DISCLAIMER,
  type ResourceRecord,
  type ResourcesService,
} from './resources.service.js';

export const resourceSchema = z
  .object({
    id: z.uuid(),
    title: z.string(),
    summary: z.string(),
    category: z.enum(GOAL_CATEGORIES),
    organization: z.string(),
    contact: z.string().nullable(),
    url: z.string().nullable(),
    region: z.string(),
    tags: z.array(z.string()),
    verified: z.literal(false),
  })
  .meta({ id: 'Resource' });

export type ResourceDto = z.infer<typeof resourceSchema>;

export const toResourceDto = (resource: ResourceRecord): ResourceDto => ({
  id: resource.id,
  title: resource.title,
  summary: resource.summary,
  category: resource.category,
  organization: resource.organization,
  contact: resource.contact,
  url: resource.url,
  region: resource.region,
  tags: resource.tags,
  verified: false,
});

const listResponse = z.object({ data: z.array(resourceSchema), disclaimer: z.string() });

export interface ResourcesRoutesOptions {
  resources: ResourcesService;
  goals: GoalsService;
}

export const resourcesRoutes: FastifyPluginAsyncZod<ResourcesRoutesOptions> = async (
  app,
  { resources, goals },
) => {
  app.addHook('onRequest', app.authenticate);

  app.get(
    '/resources',
    {
      schema: {
        tags: ['Resources'],
        summary: 'Browse illustrative local support listings',
        querystring: z.object({
          category: z.enum(GOAL_CATEGORIES).optional(),
          q: z.string().max(80).optional(),
          limit: z.coerce.number().int().min(1).max(60).default(40),
        }),
        response: { 200: listResponse, ...errorResponses },
      },
    },
    async (request) => {
      const rows = await resources.search({
        category: request.query.category,
        query: request.query.q,
        limit: request.query.limit,
      });
      return { data: rows.map(toResourceDto), disclaimer: RESOURCE_DISCLAIMER };
    },
  );

  app.get(
    '/resources/recommendations',
    {
      preHandler: app.authorize('member'),
      schema: {
        tags: ['Resources'],
        summary: "Resources related to one of the member's goals",
        querystring: z.object({ goal_id: z.uuid() }),
        response: { 200: listResponse, ...errorResponses },
      },
    },
    async (request) => {
      const context = contextOf(request);
      const goal = await goals.getOwned(context.actor.userId, request.query.goal_id);
      const rows = await resources.recommendFor([goal.category], 4);
      return { data: rows.map(toResourceDto), disclaimer: RESOURCE_DISCLAIMER };
    },
  );
};
