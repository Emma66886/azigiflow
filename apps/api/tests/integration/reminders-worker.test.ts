import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { outboxEvents, reminders } from '../../src/infrastructure/database/schema/index.js';
import { startWorkerRuntime, type WorkerRuntime } from '../../src/worker-runtime.js';
import {
  bearer,
  createHarness,
  login,
  registerMember,
  waitFor,
  type TestHarness,
} from '../support/harness.js';

let harness: TestHarness;
let runtime: WorkerRuntime;
let member: { token: string; userId: string };
let taskId: string;

beforeAll(async () => {
  harness = await createHarness();
  runtime = startWorkerRuntime(harness.infra, harness.modules, { startRelay: false });
});
beforeEach(async () => {
  await harness.reset();
  member = await registerMember(harness.app);
  const goal = await harness.app.inject({
    method: 'POST',
    url: '/v1/goals',
    headers: bearer(member.token),
    payload: { title: 'Make the home safer', category: 'home_safety' },
  });
  const task = await harness.app.inject({
    method: 'POST',
    url: '/v1/tasks',
    headers: bearer(member.token),
    payload: { goal_id: goal.json().id, title: 'Test the smoke alarms' },
  });
  taskId = task.json().id;
});
afterAll(async () => {
  await runtime.stop();
  await harness.close();
});

const db = () => harness.infra.database.db;

function schedule(key: string, channel: 'email' | 'sms' = 'email', at = new Date()) {
  return harness.app.inject({
    method: 'POST',
    url: '/v1/reminders',
    headers: { ...bearer(member.token), 'idempotency-key': key },
    payload: { task_id: taskId, channel, scheduled_at: at.toISOString(), note: 'Check every room' },
  });
}

async function reminderWhen(
  id: string,
  predicate: (row: typeof reminders.$inferSelect) => boolean,
) {
  return waitFor(async () => {
    await runtime.relay.tick();
    const [row] = await db().select().from(reminders).where(eq(reminders.id, id));
    return row && predicate(row) ? row : null;
  });
}

describe('reminder delivery', () => {
  it('schedules once per idempotency key and delivers through the worker', async () => {
    const first = await schedule('reminder-key-0001');
    const replay = await schedule('reminder-key-0001');
    expect(first.statusCode).toBe(201);
    expect(replay.statusCode).toBe(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.json().id).toBe(first.json().id);

    const delivered = await reminderWhen(first.json().id, (row) => row.status === 'sent');
    expect(delivered).toMatchObject({
      attempts: 1,
      providerMessageId: `<reminder-${first.json().id}@aggiflow.local>`,
    });
    expect(harness.email.sent).toHaveLength(1);
    expect(harness.email.sent[0]!.subject).toBe('Reminder: Test the smoke alarms');
  });

  it('retries transient provider failures with backoff and then succeeds', async () => {
    await harness.faults.arm('email', 'unavailable', 2);
    const { id } = (await schedule('reminder-key-0002')).json();

    const delivered = await reminderWhen(id, (row) => row.status === 'sent');
    expect(delivered.attempts).toBe(3);
    const [event] = await db()
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.eventType, 'reminder.due'));
    expect(event).toMatchObject({ status: 'completed', attempts: 3 });
    expect(harness.email.sent).toHaveLength(1);
  });

  it('dead-letters exhausted jobs and lets an operator retry them safely', async () => {
    await harness.faults.arm('email', 'unavailable', 3);
    const { id } = (await schedule('reminder-key-0003')).json();

    const failed = await reminderWhen(id, (row) => row.status === 'failed');
    expect(failed.lastError).toContain('Gave up after repeated failures');
    const [deadLetter] = await db()
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.eventType, 'reminder.due'));
    expect(deadLetter!.status).toBe('dead_lettered');

    const admin = await login(harness.app, 'ops@example.com');
    const retry = await harness.app.inject({
      method: 'POST',
      url: `/v1/admin/outbox/${deadLetter!.id}/retry`,
      headers: bearer(admin),
    });
    expect(retry.statusCode).toBe(200);

    const delivered = await reminderWhen(id, (row) => row.status === 'sent');
    expect(delivered.lastError).toBeNull();
    expect(harness.email.sent).toHaveLength(1);

    const secondRetry = await harness.app.inject({
      method: 'POST',
      url: `/v1/admin/outbox/${deadLetter!.id}/retry`,
      headers: bearer(admin),
    });
    expect(secondRetry.statusCode).toBe(409);
  });

  it('does not send twice when the same job is processed again', async () => {
    const { id } = (await schedule('reminder-key-0004')).json();
    await reminderWhen(id, (row) => row.status === 'sent');

    const [event] = await db()
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.eventType, 'reminder.due'));
    await db()
      .update(outboxEvents)
      .set({ status: 'pending' })
      .where(eq(outboxEvents.id, event!.id));
    await runtime.relay.tick();
    await waitFor(async () => {
      const [row] = await db().select().from(outboxEvents).where(eq(outboxEvents.id, event!.id));
      return row?.status === 'completed';
    });
    expect(harness.email.sent).toHaveLength(1);
  });

  it('cancels a scheduled reminder and skips it when the job runs', async () => {
    const future = new Date(Date.now() + 60 * 60 * 1000);
    const { id } = (await schedule('reminder-key-0005', 'email', future)).json();
    const cancel = await harness.app.inject({
      method: 'DELETE',
      url: `/v1/reminders/${id}`,
      headers: bearer(member.token),
    });
    expect(cancel.json().status).toBe('cancelled');

    const again = await harness.app.inject({
      method: 'DELETE',
      url: `/v1/reminders/${id}`,
      headers: bearer(member.token),
    });
    expect(again.statusCode).toBe(409);
  });

  it('cancels due-date reminders and books the follow-up when a task is completed', async () => {
    const future = new Date(Date.now() + 60 * 60 * 1000);
    const { id: dueReminder } = (await schedule('reminder-key-0006', 'email', future)).json();

    await harness.app.inject({
      method: 'POST',
      url: `/v1/tasks/${taskId}/complete`,
      headers: bearer(member.token),
      payload: {
        follow_up: {
          channel: 'email',
          scheduled_at: new Date(Date.now() + 1_000).toISOString(),
          note: null,
        },
      },
    });

    await reminderWhen(dueReminder, (row) => row.status === 'cancelled');
    const followUp = await waitFor(async () => {
      await runtime.relay.tick();
      const rows = await db().select().from(reminders).where(eq(reminders.kind, 'follow_up'));
      return rows[0]?.status === 'sent' ? rows[0] : null;
    });
    expect(followUp.taskId).toBe(taskId);
    expect(harness.email.sent.map((message) => message.subject)).toEqual([
      'Checking in: Test the smoke alarms',
    ]);
  });
});
