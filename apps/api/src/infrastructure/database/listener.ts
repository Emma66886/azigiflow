import { sql } from 'drizzle-orm';
import pg from 'pg';
import type { Logger } from '../../shared/observability/logger.js';
import type { Executor } from './client.js';

const CONNECT_TIMEOUT_MS = 5_000;

/**
 * Queues a Postgres notification. Run inside the transaction that makes the
 * change: Postgres delivers it only on commit, so listeners never hear about
 * a change that was rolled back.
 */
export async function notify(executor: Executor, channel: string, payload: unknown) {
  await executor.execute(sql`select pg_notify(${channel}, ${JSON.stringify(payload)})`);
}

export interface NotificationHandlers {
  onMessage(payload: string): void;
  /**
   * The connection dropped, so notifications may have been missed. The
   * subscription has ended; subscribe again to resume.
   */
  onInterrupted(): void;
}

export interface Subscription {
  close(): void;
}

/**
 * Holds one dedicated connection per process for LISTEN. It connects on the
 * first subscription, so processes that never subscribe (the worker, the
 * OpenAPI export) never open it. When the connection drops, every subscriber
 * is told and removed, and the next subscription reconnects.
 */
export class PgListener {
  private client: pg.Client | null = null;
  private connecting: Promise<pg.Client> | null = null;
  private readonly channels = new Map<string, Promise<void>>();
  private readonly subscribers = new Map<string, Set<NotificationHandlers>>();
  private closed = false;

  constructor(
    private readonly url: string,
    private readonly logger: Logger,
  ) {}

  /** Resolves once the channel is being listened to, so nothing committed afterwards is missed. */
  async subscribe(channel: string, handlers: NotificationHandlers): Promise<Subscription> {
    const client = await this.connection();

    // Registered before LISTEN completes so a notification arriving in the
    // same network read as the LISTEN acknowledgement still reaches it.
    let handlersForChannel = this.subscribers.get(channel);
    if (!handlersForChannel) {
      handlersForChannel = new Set();
      this.subscribers.set(channel, handlersForChannel);
    }
    handlersForChannel.add(handlers);
    const close = () => {
      this.subscribers.get(channel)?.delete(handlers);
    };

    try {
      await this.listen(client, channel);
    } catch (error) {
      close();
      throw error;
    }
    return { close };
  }

  async close() {
    this.closed = true;
    const client = this.client;
    this.client = null;
    this.channels.clear();
    this.subscribers.clear();
    await client?.end().catch(() => undefined);
  }

  private listen(client: pg.Client, channel: string): Promise<void> {
    let listening = this.channels.get(channel);
    if (!listening) {
      listening = client.query(`LISTEN ${client.escapeIdentifier(channel)}`).then(() => undefined);
      listening.catch(() => this.channels.delete(channel));
      this.channels.set(channel, listening);
    }
    return listening;
  }

  private connection(): Promise<pg.Client> {
    if (this.closed) return Promise.reject(new Error('The notification listener is closed.'));
    if (this.client) return Promise.resolve(this.client);
    this.connecting ??= this.connect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async connect(): Promise<pg.Client> {
    const client = new pg.Client({
      connectionString: this.url,
      connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
      keepAlive: true,
    });
    client.on('notification', (message) => this.dispatch(message.channel, message.payload ?? ''));
    client.on('error', (error) => this.drop(client, error));
    client.on('end', () => this.drop(client));

    await client.connect();
    if (this.closed) {
      await client.end().catch(() => undefined);
      throw new Error('The notification listener is closed.');
    }
    this.client = client;
    return client;
  }

  private dispatch(channel: string, payload: string) {
    for (const handlers of this.subscribers.get(channel) ?? []) {
      try {
        handlers.onMessage(payload);
      } catch (error) {
        this.logger.error({ err: error, channel }, 'notification handler failed');
      }
    }
  }

  private drop(client: pg.Client, error?: Error) {
    if (this.client !== client) return;
    this.client = null;
    this.channels.clear();
    const interrupted = [...this.subscribers.values()].flatMap((handlers) => [...handlers]);
    this.subscribers.clear();
    if (!this.closed) {
      this.logger.warn(
        { err: error, subscribers: interrupted.length },
        'notification listener disconnected',
      );
    }
    for (const handlers of interrupted) handlers.onInterrupted();
    if (error) client.end().catch(() => undefined);
  }
}
