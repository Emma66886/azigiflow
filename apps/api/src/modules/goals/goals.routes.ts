import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { GOAL_CATEGORIES, GOAL_STATUSES, RECORD_SOURCES } from '../../shared/domain.js';
import {
  errorResponses,
  idParams,
  iso,
  isoOrNull,
  nullableTimestamp,
  timestamp,
} from '../../shared/http/schemas.js';
import { contextOf } from '../../shared/http/request-context.js';
import type { GoalRecord } from './goals.repository.js';
import type { GoalsService } from './goals.service.js';

export interface GoalProgress {
  total: number;
  completed: number;
}

/** Implemented by the tasks module; injected to keep goals free of a dependency on tasks. */
export interface GoalProgressReader {
  progressByGoal(memberId: string, goalIds: string[]): Promise<Map<string, GoalProgress>>;
}

export const goalSchema = z
  .object({
    id: z.uuid(),
    conversation_id: z.uuid().nullable(),
    title: z.string(),
    description: z.string(),
    category: z.enum(GOAL_CATEGORIES),
    status: z.enum(GOAL_STATUSES),
    source: z.enum(RECORD_SOURCES),
    progress: z.object({ total: z.number().int(), completed: z.number().int() }),
    completed_at: nullableTimestamp,
    created_at: timestamp,
    updated_at: timestamp,
  })
  .meta({ id: 'Goal' });

export type GoalDto = z.infer<typeof goalSchema>;

export const toGoalDto = (goal: GoalRecord, progress?: GoalProgress): GoalDto => ({
  id: goal.id,
  conversation_id: goal.conversationId,
  title: goal.title,
  description: goal.description,
  category: goal.category,
  status: goal.status,
  source: goal.source,
  progress: progress ?? { total: 0, completed: 0 },
  completed_at: isoOrNull(goal.completedAt),
  created_at: iso(goal.createdAt),
  updated_at: iso(goal.updatedAt),
});

const goalFields = {
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(600),
  category: z.enum(GOAL_CATEGORIES),
};

export interface GoalsRoutesOptions {
  goals: GoalsService;
  progress: GoalProgressReader;
}

export const goalsRoutes: FastifyPluginAsyncZod<GoalsRoutesOptions> = async (
  app,
  { goals, progress },
) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', app.authorize('member'));

  const withProgress = async (memberId: string, records: GoalRecord[]) => {
    const counts = await progress.progressByGoal(
      memberId,
      records.map((goal) => goal.id),
    );
    return records.map((goal) => toGoalDto(goal, counts.get(goal.id)));
  };

  app.get(
    '/goals',
    {
      schema: {
        tags: ['Goals'],
        summary: "List the member's goals with task progress",
        querystring: z.object({ status: z.enum(GOAL_STATUSES).optional() }),
        response: { 200: z.object({ data: z.array(goalSchema) }), ...errorResponses },
      },
    },
    async (request) => {
      const context = contextOf(request);
      const records = await goals.list(context, request.query.status);
      return { data: await withProgress(context.actor.userId, records) };
    },
  );

  app.post(
    '/goals',
    {
      schema: {
        tags: ['Goals'],
        summary: 'Create a goal',
        body: z.object({ ...goalFields, description: goalFields.description.default('') }),
        response: { 201: goalSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const goal = await goals.create(contextOf(request), request.body);
      return reply.status(201).send(toGoalDto(goal));
    },
  );

  app.get(
    '/goals/:id',
    {
      schema: {
        tags: ['Goals'],
        summary: 'Get a goal',
        params: idParams,
        response: { 200: goalSchema, ...errorResponses },
      },
    },
    async (request) => {
      const context = contextOf(request);
      const goal = await goals.get(context, request.params.id);
      const [dto] = await withProgress(context.actor.userId, [goal]);
      return dto!;
    },
  );

  app.patch(
    '/goals/:id',
    {
      schema: {
        tags: ['Goals'],
        summary: 'Update a goal',
        params: idParams,
        body: z.object({ ...goalFields, status: z.enum(GOAL_STATUSES) }).partial(),
        response: { 200: goalSchema, ...errorResponses },
      },
    },
    async (request) => {
      const context = contextOf(request);
      const goal = await goals.update(context, request.params.id, request.body);
      const [dto] = await withProgress(context.actor.userId, [goal]);
      return dto!;
    },
  );
};
