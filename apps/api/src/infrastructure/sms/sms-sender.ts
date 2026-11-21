import { randomUUID } from 'node:crypto';
import type { Logger } from '../../shared/observability/logger.js';
import { DeliveryError } from '../delivery-error.js';
import type { FaultInjector } from '../faults/fault-injector.js';
import { SIGNATURE_HEADER, signPayload } from './signature.js';

export interface SmsMessage {
  to: string;
  body: string;
}

export interface SmsSender {
  send(message: SmsMessage): Promise<{ providerMessageId: string }>;
}

export interface SimulatedSmsOptions {
  callbackUrl: string;
  webhookSecret: string;
  callbackDelayMs?: number;
}

/**
 * Stands in for a real SMS gateway. Accepts the message, then calls the
 * delivery webhook with a signed receipt the way a provider would, which
 * exercises signature verification and receipt deduplication end to end.
 */
export class SimulatedSmsSender implements SmsSender {
  constructor(
    private readonly options: SimulatedSmsOptions,
    private readonly logger: Logger,
  ) {}

  async send(_message: SmsMessage) {
    const providerMessageId = `sim_${randomUUID()}`;
    setTimeout(
      () => void this.deliverReceipt(providerMessageId),
      this.options.callbackDelayMs ?? 1_500,
    );
    return { providerMessageId };
  }

  private async deliverReceipt(providerMessageId: string) {
    const body = JSON.stringify({
      event_id: `evt_${randomUUID()}`,
      message_id: providerMessageId,
      status: 'delivered',
      occurred_at: new Date().toISOString(),
    });
    const signature = signPayload(this.options.webhookSecret, body, Math.floor(Date.now() / 1000));

    try {
      const response = await fetch(this.options.callbackUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json', [SIGNATURE_HEADER]: signature },
        body,
      });
      if (!response.ok) {
        this.logger.warn({ status: response.status, providerMessageId }, 'sms receipt rejected');
      }
    } catch (error) {
      this.logger.warn({ err: error, providerMessageId }, 'sms receipt callback failed');
    }
  }
}

export class InMemorySmsSender implements SmsSender {
  readonly sent: (SmsMessage & { providerMessageId: string })[] = [];

  async send(message: SmsMessage) {
    const providerMessageId = `mem_${randomUUID()}`;
    this.sent.push({ ...message, providerMessageId });
    return { providerMessageId };
  }
}

export class FaultInjectingSmsSender implements SmsSender {
  constructor(
    private readonly inner: SmsSender,
    private readonly faults: FaultInjector,
  ) {}

  async send(message: SmsMessage) {
    if (await this.faults.take('sms')) {
      throw new DeliveryError('Injected fault: SMS gateway unavailable', true);
    }
    return this.inner.send(message);
  }
}
