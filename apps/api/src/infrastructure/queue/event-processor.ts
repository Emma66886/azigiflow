import { UnrecoverableError, type Job } from 'bullmq';
import type { Logger } from '../../shared/observability/logger.js';
import type { Metrics } from '../../shared/observability/metrics.js';
import type { EventJobData } from './event-queue.js';
import type { OutboxEventMap, OutboxEventType } from './events.js';
import type { OutboxRepository } from './outbox.repository.js';

export interface JobContext {
  eventId: string;
  correlationId: string | null;
  attempt: number;
  logger: Logger;
}

export interface EventHandler<T extends OutboxEventType> {
  handle(payload: OutboxEventMap[T], context: JobContext): Promise<void>;
  /** Called once when the event exhausts its attempts or fails permanently. */
  onDeadLetter?(payload: OutboxEventMap[T], reason: string, context: JobContext): Promise<void>;
}

export type EventHandlers = { [K in OutboxEventType]: EventHandler<K> };

/** Thrown by handlers for failures that retrying cannot fix. */
export class PermanentJobError extends Error {
  override name = 'PermanentJobError';
}

/** Marks a failure as transient so it is retried with backoff. */
export class TransientJobError extends Error {
  override name = 'TransientJobError';
}

export interface ProcessorDependencies {
  outbox: OutboxRepository;
  handlers: EventHandlers;
  logger: Logger;
  metrics: Metrics;
}

function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 500);
}

/**
 * Builds the queue processor. Each job is safe to run more than once: the
 * outbox row is the source of truth, so finished events are skipped and
 * handlers guard their own side effects.
 */
export function createEventProcessor(deps: ProcessorDependencies) {
  return async function processEvent(job: Job<EventJobData>): Promise<string> {
    const record = await deps.outbox.findById(job.data.eventId);
    if (!record || record.status === 'completed' || record.status === 'dead_lettered') {
      return 'skipped';
    }

    const eventType = record.eventType as OutboxEventType;
    const handler = deps.handlers[eventType] as EventHandler<OutboxEventType> | undefined;
    const attempt = job.attemptsMade + 1;
    const maxAttempts = job.opts.attempts ?? record.maxAttempts;
    const context: JobContext = {
      eventId: record.id,
      correlationId: record.correlationId,
      attempt,
      logger: deps.logger.child({
        eventId: record.id,
        eventType,
        attempt,
        correlationId: record.correlationId,
      }),
    };

    if (!handler) {
      await deps.outbox.markDeadLettered(record.id, attempt, `No handler for ${eventType}`);
      throw new UnrecoverableError(`No handler for ${eventType}`);
    }

    const payload = record.payload as unknown as OutboxEventMap[OutboxEventType];

    try {
      await handler.handle(payload as never, context);
      await deps.outbox.markCompleted(record.id, attempt);
      deps.metrics.jobs.inc({ event_type: eventType, outcome: 'completed' });
      return 'completed';
    } catch (error) {
      const reason = describe(error);
      const permanent = error instanceof PermanentJobError;

      if (permanent || attempt >= maxAttempts) {
        await deps.outbox.markDeadLettered(record.id, attempt, reason);
        await handler.onDeadLetter?.(payload as never, reason, context);
        deps.metrics.jobs.inc({ event_type: eventType, outcome: 'dead_lettered' });
        context.logger.error({ err: error }, 'job dead-lettered');
        throw new UnrecoverableError(reason);
      }

      await deps.outbox.markRetrying(record.id, attempt, reason);
      deps.metrics.jobs.inc({ event_type: eventType, outcome: 'retry' });
      context.logger.warn({ err: error, maxAttempts }, 'job failed, will retry');
      throw error;
    }
  };
}
