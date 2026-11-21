import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { FAULT_MODES, FAULT_TARGETS } from '../../infrastructure/faults/fault-injector.js';
import type { OutboxRecord } from '../../infrastructure/queue/outbox.repository.js';
import { OUTBOX_STATUSES } from '../../shared/domain.js';
import {
  errorResponses,
  idParams,
  iso,
  isoOrNull,
  nullableTimestamp,
  timestamp,
} from '../../shared/http/schemas.js';
import { contextOf } from '../../shared/http/request-context.js';
import type { EvaluationRunRecord } from './evaluations.repository.js';
import type { OperationsService } from './operations.service.js';

const outboxEventSchema = z
  .object({
    id: z.uuid(),
    event_type: z.string(),
    status: z.enum(OUTBOX_STATUSES),
    attempts: z.number().int(),
    max_attempts: z.number().int(),
    last_error: z.string().nullable(),
    correlation_id: z.string().nullable(),
    available_at: timestamp,
    dispatched_at: nullableTimestamp,
    processed_at: nullableTimestamp,
    created_at: timestamp,
  })
  .meta({ id: 'OutboxEvent' });

const faultSchema = z.object({
  target: z.enum(FAULT_TARGETS),
  mode: z.enum(FAULT_MODES),
  remaining: z.number().int(),
});

const faultsResponse = z.object({ enabled: z.boolean(), data: z.array(faultSchema) });

const evaluationSchema = z
  .object({
    id: z.uuid(),
    provider: z.string(),
    model: z.string(),
    prompt_version: z.string(),
    case_count: z.number().int(),
    passed_count: z.number().int(),
    metrics: z.record(z.string(), z.number()),
    results: z.array(z.unknown()),
    started_at: timestamp,
    completed_at: timestamp,
  })
  .meta({ id: 'EvaluationRun' });

const toOutboxDto = (event: OutboxRecord): z.infer<typeof outboxEventSchema> => ({
  id: event.id,
  event_type: event.eventType,
  status: event.status,
  attempts: event.attempts,
  max_attempts: event.maxAttempts,
  last_error: event.lastError,
  correlation_id: event.correlationId,
  available_at: iso(event.availableAt),
  dispatched_at: isoOrNull(event.dispatchedAt),
  processed_at: isoOrNull(event.processedAt),
  created_at: iso(event.createdAt),
});

const toEvaluationDto = (run: EvaluationRunRecord): z.infer<typeof evaluationSchema> => ({
  id: run.id,
  provider: run.provider,
  model: run.model,
  prompt_version: run.promptVersion,
  case_count: run.caseCount,
  passed_count: run.passedCount,
  metrics: run.metrics,
  results: run.results,
  started_at: iso(run.startedAt),
  completed_at: iso(run.completedAt),
});

export const operationsRoutes: FastifyPluginAsyncZod<{ operations: OperationsService }> = async (
  app,
  { operations },
) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', app.authorize('admin'));

  app.get(
    '/admin/overview',
    {
      schema: {
        tags: ['Operations'],
        summary: 'Operational metrics for the last 24 hours',
        response: { 200: z.record(z.string(), z.unknown()), ...errorResponses },
      },
    },
    async () => operations.overview(),
  );

  app.get(
    '/admin/outbox',
    {
      schema: {
        tags: ['Operations'],
        summary: 'Background jobs and their delivery state',
        querystring: z.object({
          status: z.enum(OUTBOX_STATUSES).optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
        }),
        response: { 200: z.object({ data: z.array(outboxEventSchema) }), ...errorResponses },
      },
    },
    async (request) => ({
      data: (await operations.listOutbox(request.query.status, request.query.limit)).map(
        toOutboxDto,
      ),
    }),
  );

  app.post(
    '/admin/outbox/:id/retry',
    {
      schema: {
        tags: ['Operations'],
        summary: 'Return a dead-lettered job to the queue',
        params: idParams,
        response: { 200: outboxEventSchema, ...errorResponses },
      },
    },
    async (request) =>
      toOutboxDto(await operations.retryOutbox(contextOf(request), request.params.id)),
  );

  app.get(
    '/admin/faults',
    {
      schema: {
        tags: ['Operations'],
        summary: 'Armed fault injections',
        response: { 200: faultsResponse, ...errorResponses },
      },
    },
    async () => ({
      enabled: operations.faultInjectionEnabled,
      data: await operations.listFaults(),
    }),
  );

  app.put(
    '/admin/faults/:target',
    {
      schema: {
        tags: ['Operations'],
        summary: 'Arm a fault that fires for the next N calls to an adapter',
        params: z.object({ target: z.enum(FAULT_TARGETS) }),
        body: z.object({ mode: z.enum(FAULT_MODES), count: z.number().int().min(1).max(20) }),
        response: { 200: faultsResponse, ...errorResponses },
      },
    },
    async (request) => ({
      enabled: true,
      data: await operations.armFault(
        contextOf(request),
        request.params.target,
        request.body.mode,
        request.body.count,
      ),
    }),
  );

  app.delete(
    '/admin/faults/:target',
    {
      schema: {
        tags: ['Operations'],
        summary: 'Disarm a fault',
        params: z.object({ target: z.enum(FAULT_TARGETS) }),
        response: { 200: faultsResponse, ...errorResponses },
      },
    },
    async (request) => ({
      enabled: true,
      data: await operations.clearFault(contextOf(request), request.params.target),
    }),
  );

  app.get(
    '/admin/evaluations',
    {
      schema: {
        tags: ['Operations'],
        summary: 'Recent evaluation runs over the synthetic conversation set',
        querystring: z.object({ limit: z.coerce.number().int().min(1).max(50).default(10) }),
        response: { 200: z.object({ data: z.array(evaluationSchema) }), ...errorResponses },
      },
    },
    async (request) => ({
      data: (await operations.listEvaluations(request.query.limit)).map(toEvaluationDto),
    }),
  );
};
