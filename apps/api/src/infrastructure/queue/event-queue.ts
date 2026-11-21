import { Queue, type ConnectionOptions } from 'bullmq';
import type { DispatchableEvent } from './outbox.repository.js';

export const EVENT_QUEUE_NAME = 'events';
export const JITTERED_BACKOFF = 'jittered';

export interface EventJobData {
  eventId: string;
  correlationId: string | null;
}

export interface EventPublisher {
  publish(event: DispatchableEvent): Promise<void>;
}

export function createEventQueue(connection: ConnectionOptions, prefix: string) {
  return new Queue<EventJobData>(EVENT_QUEUE_NAME, { connection, prefix });
}

/**
 * Job state of record lives in Postgres, so finished jobs are removed from
 * Redis. Using the outbox id as the job id makes duplicate publishes no-ops.
 */
export class QueueEventPublisher implements EventPublisher {
  constructor(private readonly queue: Queue<EventJobData>) {}

  async publish(event: DispatchableEvent) {
    await this.queue.add(
      event.eventType,
      { eventId: event.id, correlationId: event.correlationId },
      {
        jobId: event.id,
        attempts: event.maxAttempts,
        backoff: { type: JITTERED_BACKOFF },
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }
}

export async function readQueueDepth(queue: Queue): Promise<Record<string, number>> {
  const counts = await queue.getJobCounts('waiting', 'active', 'delayed', 'prioritized');
  return {
    waiting: (counts.waiting ?? 0) + (counts.prioritized ?? 0),
    active: counts.active ?? 0,
    delayed: counts.delayed ?? 0,
  };
}
