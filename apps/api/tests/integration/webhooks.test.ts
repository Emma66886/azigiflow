import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { reminders } from '../../src/infrastructure/database/schema/index.js';
import { SIGNATURE_HEADER, signPayload } from '../../src/infrastructure/sms/signature.js';
import { startWorkerRuntime, type WorkerRuntime } from '../../src/worker-runtime.js';
import { bearer, createHarness, login, waitFor, type TestHarness } from '../support/harness.js';

const SECRET = 'test-webhook-secret-value';

let harness: TestHarness;
let runtime: WorkerRuntime;
let providerMessageId: string;
let reminderId: string;

beforeAll(async () => {
  harness = await createHarness();
  runtime = startWorkerRuntime(harness.infra, harness.modules, { startRelay: false });
});

beforeEach(async () => {
  await harness.reset();
  // Rosa is seeded with SMS enabled and a phone number.
  const token = await login(harness.app, 'rosa@example.com');
  const goal = await harness.app.inject({
    method: 'POST',
    url: '/v1/goals',
    headers: bearer(token),
    payload: { title: 'Arrange a routine checkup', category: 'health_appointments' },
  });
  const task = await harness.app.inject({
    method: 'POST',
    url: '/v1/tasks',
    headers: bearer(token),
    payload: { goal_id: goal.json().id, title: 'Call the clinic' },
  });
  const reminder = await harness.app.inject({
    method: 'POST',
    url: '/v1/reminders',
    headers: bearer(token),
    payload: { task_id: task.json().id, channel: 'sms', scheduled_at: new Date().toISOString() },
  });
  reminderId = reminder.json().id;

  const sent = await waitFor(async () => {
    await runtime.relay.tick();
    const [row] = await harness.infra.database.db
      .select()
      .from(reminders)
      .where(eq(reminders.id, reminderId));
    return row?.status === 'sent' ? row : null;
  });
  providerMessageId = sent.providerMessageId!;
});

afterAll(async () => {
  await runtime.stop();
  await harness.close();
});

function deliver(body: Record<string, unknown>, signature?: string) {
  const raw = JSON.stringify(body);
  return harness.app.inject({
    method: 'POST',
    url: '/v1/webhooks/sms',
    headers: {
      'content-type': 'application/json',
      [SIGNATURE_HEADER]: signature ?? signPayload(SECRET, raw, Math.floor(Date.now() / 1000)),
    },
    payload: raw,
  });
}

const receipt = (eventId: string, status = 'delivered') => ({
  event_id: eventId,
  message_id: providerMessageId,
  status,
  occurred_at: new Date().toISOString(),
});

describe('SMS delivery webhook', () => {
  it('applies a signed receipt to the reminder', async () => {
    const response = await deliver(receipt('evt-1'));
    expect(response.json()).toEqual({ received: true, duplicate: false });
    const [row] = await harness.infra.database.db
      .select()
      .from(reminders)
      .where(eq(reminders.id, reminderId));
    expect(row!.status).toBe('delivered');
    expect(row!.deliveredAt).not.toBeNull();
  });

  it('acknowledges duplicate deliveries without applying them again', async () => {
    await deliver(receipt('evt-2'));
    const duplicate = await deliver(receipt('evt-2', 'failed'));
    expect(duplicate.statusCode).toBe(200);
    expect(duplicate.json().duplicate).toBe(true);
    const [row] = await harness.infra.database.db
      .select()
      .from(reminders)
      .where(eq(reminders.id, reminderId));
    expect(row!.status).toBe('delivered');
  });

  it('rejects unsigned, tampered and replayed-late requests', async () => {
    const body = receipt('evt-3');
    const stale = signPayload(SECRET, JSON.stringify(body), Math.floor(Date.now() / 1000) - 3_600);
    const forged = signPayload(
      'not-the-real-secret',
      JSON.stringify(body),
      Math.floor(Date.now() / 1000),
    );

    for (const signature of ['', stale, forged]) {
      const response = await deliver(body, signature);
      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe('invalid_signature');
    }
    const [row] = await harness.infra.database.db
      .select()
      .from(reminders)
      .where(eq(reminders.id, reminderId));
    expect(row!.status).toBe('sent');
  });
});
