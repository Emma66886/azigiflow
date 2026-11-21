import type { Job } from 'bullmq';
import { UnrecoverableError } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import {
  createEventProcessor,
  PermanentJobError,
  type EventHandlers,
} from '../../src/infrastructure/queue/event-processor.js';
import type { EventJobData, EventPublisher } from '../../src/infrastructure/queue/event-queue.js';
import { OutboxRelay } from '../../src/infrastructure/queue/outbox-relay.js';
import type {
  OutboxRecord,
  OutboxRepository,
} from '../../src/infrastructure/queue/outbox.repository.js';
import { createLogger } from '../../src/shared/observability/logger.js';
import { Metrics } from '../../src/shared/observability/metrics.js';

const logger = createLogger({ level: 'silent', pretty: false, service: 'test' });

function record(overrides: Partial<OutboxRecord> = {}): OutboxRecord {
  return {
    id: 'evt-1',
    eventType: 'reminder.due',
    payload: { reminderId: 'rem-1' },
    status: 'dispatched',
    attempts: 0,
    maxAttempts: 3,
    availableAt: new Date(),
    idempotencyKey: 'reminder.due:rem-1',
    correlationId: 'req-1',
    lastError: null,
    dispatchedAt: new Date(),
    processedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function fakeRepository(stored: OutboxRecord) {
  return {
    findById: vi.fn(async () => stored),
    markCompleted: vi.fn(async () => undefined),
    markRetrying: vi.fn(async () => undefined),
    markDeadLettered: vi.fn(async () => undefined),
  };
}

const job = (attemptsMade: number, attempts = 3) =>
  ({
    data: { eventId: 'evt-1', correlationId: 'req-1' },
    attemptsMade,
    opts: { attempts },
  }) as unknown as Job<EventJobData>;

function processorWith(repository: ReturnType<typeof fakeRepository>, handle: () => Promise<void>) {
  const onDeadLetter = vi.fn(async () => undefined);
  const handlers = {
    'reminder.due': { handle, onDeadLetter },
  } as unknown as EventHandlers;
  const processor = createEventProcessor({
    outbox: repository as unknown as OutboxRepository,
    handlers,
    logger,
    metrics: new Metrics({ service: 'test' }),
  });
  return { processor, onDeadLetter };
}

describe('event processor', () => {
  it('marks the event completed after the handler succeeds', async () => {
    const repository = fakeRepository(record());
    const { processor } = processorWith(repository, async () => undefined);
    await expect(processor(job(0))).resolves.toBe('completed');
    expect(repository.markCompleted).toHaveBeenCalledWith('evt-1', 1);
  });

  it('skips events that already finished, so redelivery is harmless', async () => {
    const handle = vi.fn(async () => undefined);
    const { processor } = processorWith(fakeRepository(record({ status: 'completed' })), handle);
    await expect(processor(job(0))).resolves.toBe('skipped');
    expect(handle).not.toHaveBeenCalled();
  });

  it('records a retry and rethrows on a transient failure', async () => {
    const repository = fakeRepository(record());
    const { processor, onDeadLetter } = processorWith(repository, async () => {
      throw new Error('provider timeout');
    });
    await expect(processor(job(0))).rejects.toThrow('provider timeout');
    expect(repository.markRetrying).toHaveBeenCalledWith('evt-1', 1, 'provider timeout');
    expect(onDeadLetter).not.toHaveBeenCalled();
  });

  it('dead-letters on the final attempt and runs the dead-letter hook once', async () => {
    const repository = fakeRepository(record());
    const { processor, onDeadLetter } = processorWith(repository, async () => {
      throw new Error('still down');
    });
    await expect(processor(job(2, 3))).rejects.toBeInstanceOf(UnrecoverableError);
    expect(repository.markDeadLettered).toHaveBeenCalledWith('evt-1', 3, 'still down');
    expect(onDeadLetter).toHaveBeenCalledOnce();
  });

  it('dead-letters permanent failures without spending retries', async () => {
    const repository = fakeRepository(record());
    const { processor } = processorWith(repository, async () => {
      throw new PermanentJobError('mailbox does not exist');
    });
    await expect(processor(job(0, 5))).rejects.toBeInstanceOf(UnrecoverableError);
    expect(repository.markRetrying).not.toHaveBeenCalled();
    expect(repository.markDeadLettered).toHaveBeenCalledWith('evt-1', 1, 'mailbox does not exist');
  });
});

describe('outbox relay', () => {
  const events = [
    { id: 'evt-1', eventType: 'reminder.due', maxAttempts: 3, correlationId: null },
    { id: 'evt-2', eventType: 'case.created', maxAttempts: 3, correlationId: null },
  ];

  it('publishes every claimed event', async () => {
    const repository = { claimDue: vi.fn(async () => events), releaseClaim: vi.fn() };
    const publisher: EventPublisher = { publish: vi.fn(async () => undefined) };
    const relay = new OutboxRelay(repository as unknown as OutboxRepository, publisher, logger);
    await expect(relay.tick()).resolves.toBe(2);
    expect(repository.releaseClaim).not.toHaveBeenCalled();
  });

  it('returns claims to pending when the queue is unreachable', async () => {
    const repository = {
      claimDue: vi.fn(async () => events),
      releaseClaim: vi.fn(async () => undefined),
    };
    const publisher: EventPublisher = {
      publish: vi.fn(async () => {
        throw new Error('connect ECONNREFUSED 127.0.0.1:6379');
      }),
    };
    const relay = new OutboxRelay(repository as unknown as OutboxRepository, publisher, logger);
    await expect(relay.tick()).resolves.toBe(0);
    expect(repository.releaseClaim).toHaveBeenCalledTimes(2);
  });
});
