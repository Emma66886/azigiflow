import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { Writable } from 'node:stream';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import {
  createInfrastructure,
  createModules,
  type Infrastructure,
  type Modules,
} from '../../src/container.js';
import { seedDemoData } from '../../src/infrastructure/database/seed.js';
import { DEMO_PASSWORD } from '../../src/infrastructure/database/seed-data.js';
import { InMemoryEmailSender } from '../../src/infrastructure/email/email-sender.js';
import { InMemoryFaultInjector } from '../../src/infrastructure/faults/fault-injector.js';
import { ScriptedPlannerProvider } from '../../src/infrastructure/llm/scripted/scripted-provider.js';
import type { LlmProvider } from '../../src/infrastructure/llm/types.js';
import { InMemorySmsSender } from '../../src/infrastructure/sms/sms-sender.js';
import { loadConfig } from '../../src/shared/config/env.js';
import { createLogger } from '../../src/shared/observability/logger.js';
import { testEnv } from './test-env.js';

export class LogCapture extends Writable {
  readonly lines: string[] = [];

  override _write(chunk: Buffer, _encoding: BufferEncoding, callback: () => void) {
    this.lines.push(chunk.toString());
    callback();
  }

  get text() {
    return this.lines.join('');
  }
}

export interface TestHarness {
  app: FastifyInstance;
  infra: Infrastructure;
  modules: Modules;
  email: InMemoryEmailSender;
  sms: InMemorySmsSender;
  faults: InMemoryFaultInjector;
  logs: LogCapture;
  reset(): Promise<void>;
  close(): Promise<void>;
}

export async function createHarness(
  options: { llm?: LlmProvider; env?: Record<string, string> } = {},
): Promise<TestHarness> {
  const config = loadConfig(testEnv(options.env));
  const logs = new LogCapture();
  const logger = createLogger({ level: 'info', pretty: false, service: 'test' }, logs);
  const email = new InMemoryEmailSender();
  const sms = new InMemorySmsSender();
  const faults = new InMemoryFaultInjector();
  const infra = createInfrastructure(config, logger, 'test', {
    llm: options.llm ?? new ScriptedPlannerProvider({ delayMs: 0 }),
    email,
    sms,
    faults,
  });
  const modules = createModules(infra);
  const app = await buildApp({ infra, modules });
  await app.ready();
  // The request-path Redis client fails fast while connecting; wait so rate limits apply from the first request.
  if (infra.redis.status !== 'ready') await once(infra.redis, 'ready');

  return {
    app,
    infra,
    modules,
    email,
    sms,
    faults,
    logs,
    async reset() {
      await infra.database.db.execute(
        sql`truncate table users, conversations, outbox_events, audit_events, webhook_receipts, evaluation_runs restart identity cascade`,
      );
      await seedDemoData(config.database.url);
      await infra.queue.obliterate({ force: true });
      const keys = await infra.redis.keys(`${config.redis.queuePrefix}:rate-limit:*`);
      if (keys.length > 0) await infra.redis.del(...keys);
      email.sent.length = 0;
      sms.sent.length = 0;
      for (const target of ['llm', 'email', 'sms'] as const) await faults.clear(target);
    },
    async close() {
      await app.close();
      await infra.close();
    },
  };
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

export async function login(
  app: FastifyInstance,
  email: string,
  password = DEMO_PASSWORD,
): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/login',
    payload: { email, password },
  });
  if (response.statusCode !== 200) throw new Error(`login failed for ${email}: ${response.body}`);
  return response.json().session.token;
}

export async function registerMember(app: FastifyInstance, name = 'Test Member') {
  const email = `member-${randomUUID().slice(0, 8)}@example.com`;
  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/register',
    payload: {
      email,
      password: 'correct-horse-battery',
      display_name: name,
      timezone: 'America/New_York',
    },
  });
  if (response.statusCode !== 201) throw new Error(`registration failed: ${response.body}`);
  const body = response.json();
  return { token: body.session.token as string, userId: body.user.id as string, email };
}

export async function createConversation(app: FastifyInstance, token: string): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/conversations',
    headers: bearer(token),
    payload: {},
  });
  return response.json().id;
}

export function sendMessage(
  app: FastifyInstance,
  token: string,
  conversationId: string,
  content: string,
  options: { idempotencyKey?: string; stream?: boolean } = {},
) {
  return app.inject({
    method: 'POST',
    url: `/v1/conversations/${conversationId}/messages`,
    headers: {
      ...bearer(token),
      ...(options.idempotencyKey ? { 'idempotency-key': options.idempotencyKey } : {}),
      ...(options.stream ? { accept: 'text/event-stream' } : {}),
    },
    payload: { content },
  });
}

export interface SseEvent {
  event: string;
  data: unknown;
}

export function parseSse(body: string): SseEvent[] {
  return body
    .split('\n\n')
    .map((block) => block.trim())
    .filter((block) => block.startsWith('event:'))
    .map((block) => {
      const [eventLine, ...dataLines] = block.split('\n');
      const data = dataLines.map((line) => line.replace(/^data: /, '')).join('\n');
      return { event: eventLine!.replace('event: ', ''), data: JSON.parse(data) };
    });
}

export async function waitFor<T>(
  probe: () => Promise<T | null | undefined | false>,
  { timeoutMs = 10_000, intervalMs = 50 } = {},
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('waitFor timed out');
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

export interface EventStreamReader {
  /** The next event, or null once the server has ended the stream. */
  next(timeoutMs?: number): Promise<SseEvent | null>;
  close(): void;
}

/** Opens a Server-Sent Events stream over real HTTP, which `inject` cannot hold open. */
export async function openEventStream(
  baseUrl: string,
  path: string,
  token: string,
): Promise<EventStreamReader> {
  const controller = new AbortController();
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { ...bearer(token), accept: 'text/event-stream' },
    signal: controller.signal,
  });
  if (!response.ok || !response.body) {
    throw new Error(`event stream failed with ${response.status}: ${await response.text()}`);
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  const pending: SseEvent[] = [];
  let inflight: ReturnType<typeof reader.read> | null = null;
  let buffer = '';
  let ended = false;

  return {
    async next(timeoutMs = 5_000) {
      const deadline = Date.now() + timeoutMs;
      while (pending.length === 0 && !ended) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error(`no event on ${path} within ${timeoutMs}ms`);
        // A read that loses the race stays in flight so its chunk is not lost.
        inflight ??= reader.read();
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), remaining);
        });
        const chunk = await Promise.race([inflight, timeout]);
        clearTimeout(timer);
        if (!chunk) continue;
        inflight = null;
        if (chunk.done) {
          ended = true;
          break;
        }
        buffer += chunk.value;
        const boundary = buffer.lastIndexOf('\n\n');
        if (boundary === -1) continue;
        pending.push(...parseSse(buffer.slice(0, boundary + 2)));
        buffer = buffer.slice(boundary + 2);
      }
      return pending.shift() ?? null;
    },
    close() {
      controller.abort();
    },
  };
}
