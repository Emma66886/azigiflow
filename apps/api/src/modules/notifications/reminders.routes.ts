import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { NOTIFICATION_CHANNELS, REMINDER_KINDS, REMINDER_STATUSES } from '../../shared/domain.js';
import {
  errorResponses,
  idempotencyHeaders,
  idParams,
  iso,
  isoOrNull,
  nullableTimestamp,
  timestamp,
} from '../../shared/http/schemas.js';
import { contextOf } from '../../shared/http/request-context.js';
import type { ReminderRecord } from './reminders.repository.js';
import type { RemindersService } from './reminders.service.js';

const reminderSchema = z
  .object({
    id: z.uuid(),
    task_id: z.uuid(),
    task_title: z.string().nullable(),
    kind: z.enum(REMINDER_KINDS),
    channel: z.enum(NOTIFICATION_CHANNELS),
    note: z.string().nullable(),
    scheduled_at: timestamp,
    status: z.enum(REMINDER_STATUSES),
    attempts: z.number().int(),
    last_error: z.string().nullable(),
    provider_message_id: z.string().nullable(),
    sent_at: nullableTimestamp,
    delivered_at: nullableTimestamp,
    created_at: timestamp,
  })
  .meta({ id: 'Reminder' });

const toReminderDto = (
  reminder: ReminderRecord & { taskTitle?: string | null },
): z.infer<typeof reminderSchema> => ({
  id: reminder.id,
  task_id: reminder.taskId,
  task_title: reminder.taskTitle ?? null,
  kind: reminder.kind,
  channel: reminder.channel,
  note: reminder.note,
  scheduled_at: iso(reminder.scheduledAt),
  status: reminder.status,
  attempts: reminder.attempts,
  last_error: reminder.lastError,
  provider_message_id: reminder.providerMessageId,
  sent_at: isoOrNull(reminder.sentAt),
  delivered_at: isoOrNull(reminder.deliveredAt),
  created_at: iso(reminder.createdAt),
});

export const remindersRoutes: FastifyPluginAsyncZod<{ reminders: RemindersService }> = async (
  app,
  { reminders },
) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', app.authorize('member'));

  app.get(
    '/reminders',
    {
      schema: {
        tags: ['Reminders'],
        summary: 'Reminders with their delivery status',
        querystring: z.object({
          task_id: z.uuid().optional(),
          status: z.enum(REMINDER_STATUSES).optional(),
        }),
        response: { 200: z.object({ data: z.array(reminderSchema) }), ...errorResponses },
      },
    },
    async (request) => {
      const records = await reminders.list(contextOf(request), {
        taskId: request.query.task_id,
        statuses: request.query.status ? [request.query.status] : undefined,
      });
      return { data: records.map(toReminderDto) };
    },
  );

  app.post(
    '/reminders',
    {
      schema: {
        tags: ['Reminders'],
        summary: 'Schedule a reminder for a task',
        description:
          'Send an Idempotency-Key header so a retried request cannot schedule a second reminder. A replay returns the original with status 200.',
        headers: idempotencyHeaders,
        body: z.object({
          task_id: z.uuid(),
          channel: z.enum(NOTIFICATION_CHANNELS),
          scheduled_at: z.iso.datetime({ offset: true }),
          note: z.string().trim().max(280).nullable().default(null),
        }),
        response: { 200: reminderSchema, 201: reminderSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const result = await reminders.schedule(
        contextOf(request),
        {
          taskId: request.body.task_id,
          channel: request.body.channel,
          scheduledAt: new Date(request.body.scheduled_at),
          note: request.body.note,
        },
        request.headers['idempotency-key'] ?? null,
      );
      if (!result.created) reply.header('idempotent-replayed', 'true');
      return reply.status(result.created ? 201 : 200).send(toReminderDto(result.reminder));
    },
  );

  app.delete(
    '/reminders/:id',
    {
      schema: {
        tags: ['Reminders'],
        summary: 'Cancel a scheduled reminder',
        params: idParams,
        response: { 200: reminderSchema, ...errorResponses },
      },
    },
    async (request) => toReminderDto(await reminders.cancel(contextOf(request), request.params.id)),
  );
};
