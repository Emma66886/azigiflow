import type { Logger } from '../../shared/observability/logger.js';
import type { EventPublisher } from './event-queue.js';
import type { OutboxRepository } from './outbox.repository.js';

const STALE_CLAIM_MS = 5 * 60_000;
const SWEEP_EVERY_TICKS = 60;

export class OutboxRelay {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private ticks = 0;

  constructor(
    private readonly repository: OutboxRepository,
    private readonly publisher: EventPublisher,
    private readonly logger: Logger,
    private readonly batchSize = 50,
  ) {}

  /** Publishes one batch of due events and returns how many reached the queue. */
  async tick(): Promise<number> {
    const events = await this.repository.claimDue(this.batchSize);
    let published = 0;

    for (const event of events) {
      try {
        await this.publisher.publish(event);
        published += 1;
      } catch (error) {
        // The queue is unavailable; return the claim so the next tick retries.
        await this.repository.releaseClaim(event.id);
        this.logger.warn(
          { err: error, eventId: event.id, eventType: event.eventType },
          'outbox publish failed, event returned to pending',
        );
      }
    }

    if (published > 0) this.logger.debug({ published }, 'outbox events published');
    return published;
  }

  async sweep(): Promise<number> {
    const requeued = await this.repository.requeueStale(new Date(Date.now() - STALE_CLAIM_MS));
    if (requeued > 0) this.logger.warn({ requeued }, 'requeued stale outbox claims');
    return requeued;
  }

  start(intervalMs: number) {
    const loop = async () => {
      if (!this.running) return;
      try {
        await this.tick();
        this.ticks += 1;
        if (this.ticks % SWEEP_EVERY_TICKS === 0) await this.sweep();
      } catch (error) {
        this.logger.error({ err: error }, 'outbox relay tick failed');
      }
      if (this.running) this.timer = setTimeout(loop, intervalMs);
    };

    this.running = true;
    void loop();
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
