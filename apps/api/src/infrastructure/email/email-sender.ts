import nodemailer, { type Transporter } from 'nodemailer';
import type { Logger } from '../../shared/observability/logger.js';
import { DeliveryError } from '../delivery-error.js';
import type { FaultInjector } from '../faults/fault-injector.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Deterministic per intent so a repeated send can be recognised downstream. */
  messageId: string;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<{ providerMessageId: string }>;
}

export class SmtpEmailSender implements EmailSender {
  private readonly transport: Transporter;

  constructor(
    url: string,
    private readonly from: string,
  ) {
    this.transport = nodemailer.createTransport(url);
  }

  async send(message: EmailMessage) {
    try {
      const info = await this.transport.sendMail({
        from: this.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        messageId: message.messageId,
      });
      return { providerMessageId: info.messageId };
    } catch (error) {
      const responseCode = (error as { responseCode?: number }).responseCode;
      const permanent = typeof responseCode === 'number' && responseCode >= 500;
      throw new DeliveryError('SMTP delivery failed', !permanent, { cause: error });
    }
  }
}

/** Development transport: records that a message was accepted without printing its content. */
export class ConsoleEmailSender implements EmailSender {
  constructor(private readonly logger: Logger) {}

  async send(message: EmailMessage) {
    this.logger.info({ messageId: message.messageId }, 'email accepted by console transport');
    return { providerMessageId: message.messageId };
  }
}

export class InMemoryEmailSender implements EmailSender {
  readonly sent: EmailMessage[] = [];

  async send(message: EmailMessage) {
    this.sent.push(message);
    return { providerMessageId: message.messageId };
  }
}

export class FaultInjectingEmailSender implements EmailSender {
  constructor(
    private readonly inner: EmailSender,
    private readonly faults: FaultInjector,
  ) {}

  async send(message: EmailMessage) {
    if (await this.faults.take('email')) {
      throw new DeliveryError('Injected fault: email provider unavailable', true);
    }
    return this.inner.send(message);
  }
}
