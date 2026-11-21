import { Worker } from 'bullmq';
import type { Infrastructure, Modules } from './container.js';
import { jitteredBackoff } from './infrastructure/queue/backoff.js';
import { createEventProcessor } from './infrastructure/queue/event-processor.js';
import {
  EVENT_QUEUE_NAME,
  QueueEventPublisher,
  type EventJobData,
} from './infrastructure/queue/event-queue.js';
import { OutboxRelay } from './infrastructure/queue/outbox-relay.js';
import { createRedis } from './infrastructure/redis.js';

export interface WorkerRuntime {
  relay: OutboxRelay;
  worker: Worker<EventJobData>;
  stop(): Promise<void>;
}

/**
 * Starts the outbox relay and the queue consumer. Both are safe to run as
 * several replicas: the relay claims rows with SKIP LOCKED, and job ids are
 * outbox ids, so a duplicate publish is ignored by the queue.
 */
export function startWorkerRuntime(
  infra: Infrastructure,
  modules: Modules,
  options: { pollIntervalMs?: number; startRelay?: boolean } = {},
): WorkerRuntime {
  const { config, logger, metrics } = infra;
  const connection = createRedis(config.redis.url, 'queue');
  connection.on('error', (error) => logger.warn({ err: error }, 'worker redis connection error'));

  const relay = new OutboxRelay(
    modules.outboxRepository,
    new QueueEventPublisher(infra.queue),
    logger,
  );
  const worker = new Worker<EventJobData>(
    EVENT_QUEUE_NAME,
    createEventProcessor({
      outbox: modules.outboxRepository,
      handlers: modules.eventHandlers,
      logger,
      metrics,
    }),
    {
      connection,
      prefix: config.redis.queuePrefix,
      concurrency: config.jobs.concurrency,
      settings: {
        backoffStrategy: (attemptsMade: number) =>
          jitteredBackoff(attemptsMade, {
            baseMs: config.jobs.backoffBaseMs,
            maxMs: config.jobs.backoffMaxMs,
          }),
      },
    },
  );

  worker.on('error', (error) => logger.error({ err: error }, 'worker error'));

  if (options.startRelay !== false) {
    relay.start(options.pollIntervalMs ?? config.jobs.outboxPollIntervalMs);
  }

  return {
    relay,
    worker,
    async stop() {
      relay.stop();
      await worker.close();
      await connection.quit().catch(() => undefined);
    },
  };
}
