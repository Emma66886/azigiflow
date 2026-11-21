import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  NOTIFICATION_CHANNELS,
  RECORD_SOURCES,
  TASK_PRIORITIES,
  TASK_STATUSES,
} from '../../shared/domain.js';
import {
  errorResponses,
  idParams,
  iso,
  isoOrNull,
  nullableTimestamp,
  timestamp,
} from '../../shared/http/schemas.js';
import { contextOf } from '../../shared/http/request-context.js';
import type { TaskRecord } from './tasks.repository.js';
import type { TasksService } from './tasks.service.js';

export const taskSchema = z
  .object({
    id: z.uuid(),
    goal_id: z.uuid(),
    title: z.string(),
    description: z.string(),
    status: z.enum(TASK_STATUSES),
    priority: z.enum(TASK_PRIORITIES),
    due_at: nullableTimestamp,
    completed_at: nullableTimestamp,
    source: z.enum(RECORD_SOURCES),
    created_at: timestamp,
    updated_at: timestamp,
  })
  .meta({ id: 'Task' });

export type TaskDto = z.infer<typeof taskSchema>;

export const toTaskDto = (task: TaskRecord): TaskDto => ({
  id: task.id,
  goal_id: task.goalId,
  title: task.title,
  description: task.description,
  status: task.status,
  priority: task.priority,
  due_at: isoOrNull(task.dueAt),
  completed_at: isoOrNull(task.completedAt),
  source: task.source,
  created_at: iso(task.createdAt),
  updated_at: iso(task.updatedAt),
});

const statusList = z
  .string()
  .max(80)
  .transform((value) => value.split(',').map((item) => item.trim()))
  .pipe(z.array(z.enum(TASK_STATUSES)));

const taskFields = {
  title: z.string().trim().min(3).max(140),
  description: z.string().trim().max(800),
  priority: z.enum(TASK_PRIORITIES),
  due_at: z.iso.datetime({ offset: true }).nullable(),
};

const toDate = (value: string | null | undefined) =>
  value === undefined ? undefined : value === null ? null : new Date(value);

export const tasksRoutes: FastifyPluginAsyncZod<{ tasks: TasksService }> = async (
  app,
  { tasks },
) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', app.authorize('member'));

  app.get(
    '/tasks',
    {
      schema: {
        tags: ['Tasks'],
        summary: "List the member's tasks",
        querystring: z.object({
          status: statusList
            .optional()
            .describe('Comma-separated statuses, for example todo,in_progress'),
          goal_id: z.uuid().optional(),
          due_before: z.iso.datetime({ offset: true }).optional(),
        }),
        response: { 200: z.object({ data: z.array(taskSchema) }), ...errorResponses },
      },
    },
    async (request) => {
      const records = await tasks.list(contextOf(request), {
        statuses: request.query.status,
        goalId: request.query.goal_id,
        dueBefore: toDate(request.query.due_before) ?? undefined,
      });
      return { data: records.map(toTaskDto) };
    },
  );

  app.post(
    '/tasks',
    {
      schema: {
        tags: ['Tasks'],
        summary: "Create a task under one of the member's goals",
        body: z.object({
          goal_id: z.uuid(),
          ...taskFields,
          description: taskFields.description.default(''),
          priority: taskFields.priority.default('medium'),
          due_at: taskFields.due_at.default(null),
        }),
        response: { 201: taskSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const body = request.body;
      const task = await tasks.create(contextOf(request), {
        goalId: body.goal_id,
        title: body.title,
        description: body.description,
        priority: body.priority,
        dueAt: toDate(body.due_at) ?? null,
      });
      return reply.status(201).send(toTaskDto(task));
    },
  );

  app.get(
    '/tasks/:id',
    {
      schema: {
        tags: ['Tasks'],
        summary: 'Get a task',
        params: idParams,
        response: { 200: taskSchema, ...errorResponses },
      },
    },
    async (request) => toTaskDto(await tasks.get(contextOf(request), request.params.id)),
  );

  app.patch(
    '/tasks/:id',
    {
      schema: {
        tags: ['Tasks'],
        summary: 'Update task details or status',
        description: 'Status changes follow the task lifecycle; invalid transitions return 409.',
        params: idParams,
        body: z.object({ ...taskFields, status: z.enum(TASK_STATUSES) }).partial(),
        response: { 200: taskSchema, ...errorResponses },
      },
    },
    async (request) => {
      const body = request.body;
      const task = await tasks.update(contextOf(request), request.params.id, {
        title: body.title,
        description: body.description,
        priority: body.priority,
        dueAt: toDate(body.due_at),
        status: body.status,
      });
      return toTaskDto(task);
    },
  );

  app.post(
    '/tasks/:id/complete',
    {
      schema: {
        tags: ['Tasks'],
        summary: 'Complete a task, optionally scheduling a follow-up reminder',
        params: idParams,
        // Fastify passes null for an empty body, so the whole body is optional.
        body: z
          .object({
            follow_up: z
              .object({
                channel: z.enum(NOTIFICATION_CHANNELS),
                scheduled_at: z.iso.datetime({ offset: true }),
                note: z.string().trim().max(280).nullable().default(null),
              })
              .nullish(),
          })
          .nullish(),
        response: { 200: taskSchema, ...errorResponses },
      },
    },
    async (request) => {
      const followUp = request.body?.follow_up ?? null;
      const task = await tasks.complete(
        contextOf(request),
        request.params.id,
        followUp
          ? {
              channel: followUp.channel,
              scheduledAt: new Date(followUp.scheduled_at),
              note: followUp.note,
            }
          : null,
      );
      return toTaskDto(task);
    },
  );
};
