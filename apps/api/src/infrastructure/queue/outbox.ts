import type { Executor } from '../database/client.js';
import { outboxEvents } from '../database/schema/index.js';
import type { OutboxEventMap, OutboxEventType } from './events.js';

export interface OutboxMessage<T extends OutboxEventType> {
  type: T;
  payload: OutboxEventMap[T];
  /** Unique per intent, so retried requests cannot schedule the same work twice. */
  idempotencyKey: string;
  availableAt?: Date;
  correlationId?: string | null;
}

/**
 * Writes job intent inside the caller's transaction. The relay publishes it to
 * the queue only after the business change has committed.
 */
export class Outbox {
  constructor(private readonly maxAttempts: number) {}

  async enqueue<T extends OutboxEventType>(executor: Executor, message: OutboxMessage<T>) {
    await executor
      .insert(outboxEvents)
      .values({
        eventType: message.type,
        payload: message.payload as unknown as Record<string, unknown>,
        idempotencyKey: message.idempotencyKey,
        availableAt: message.availableAt ?? new Date(),
        correlationId: message.correlationId ?? null,
        maxAttempts: this.maxAttempts,
      })
      .onConflictDoNothing({ target: outboxEvents.idempotencyKey });
  }
}
