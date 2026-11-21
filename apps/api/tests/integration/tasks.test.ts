import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditEvents, outboxEvents } from '../../src/infrastructure/database/schema/index.js';
import { bearer, createHarness, registerMember, type TestHarness } from '../support/harness.js';

let harness: TestHarness;
let member: { token: string; userId: string };
let goalId: string;

beforeAll(async () => {
  harness = await createHarness();
});
beforeEach(async () => {
  await harness.reset();
  member = await registerMember(harness.app);
  const goal = await harness.app.inject({
    method: 'POST',
    url: '/v1/goals',
    headers: bearer(member.token),
    payload: { title: 'Get paperwork in order', category: 'paperwork' },
  });
  goalId = goal.json().id;
});
afterAll(() => harness.close());

async function createTask(title = 'Gather documents into one folder') {
  const response = await harness.app.inject({
    method: 'POST',
    url: '/v1/tasks',
    headers: bearer(member.token),
    payload: { goal_id: goalId, title, priority: 'high' },
  });
  expect(response.statusCode).toBe(201);
  return response.json();
}

describe('task lifecycle', () => {
  it('creates, lists, updates and completes a task', async () => {
    const task = await createTask();
    const due = new Date(Date.now() + 3 * 86_400_000).toISOString();

    const updated = await harness.app.inject({
      method: 'PATCH',
      url: `/v1/tasks/${task.id}`,
      headers: bearer(member.token),
      payload: {
        title: 'Gather documents into the blue folder',
        due_at: due,
        status: 'in_progress',
      },
    });
    expect(updated.json()).toMatchObject({
      title: 'Gather documents into the blue folder',
      status: 'in_progress',
      due_at: due,
    });

    const completed = await harness.app.inject({
      method: 'POST',
      url: `/v1/tasks/${task.id}/complete`,
      headers: bearer(member.token),
    });
    expect(completed.statusCode).toBe(200);
    expect(completed.json().status).toBe('completed');
    expect(completed.json().completed_at).not.toBeNull();

    const listed = await harness.app.inject({
      method: 'GET',
      url: '/v1/tasks?status=completed',
      headers: bearer(member.token),
    });
    expect(listed.json().data.map((item: { id: string }) => item.id)).toEqual([task.id]);

    const goal = await harness.app.inject({
      method: 'GET',
      url: `/v1/goals/${goalId}`,
      headers: bearer(member.token),
    });
    expect(goal.json().progress).toEqual({ total: 1, completed: 1 });
  });

  it('rejects invalid transitions with 409', async () => {
    const task = await createTask();
    await harness.app.inject({
      method: 'POST',
      url: `/v1/tasks/${task.id}/complete`,
      headers: bearer(member.token),
    });
    const again = await harness.app.inject({
      method: 'POST',
      url: `/v1/tasks/${task.id}/complete`,
      headers: bearer(member.token),
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('invalid_transition');
  });

  it('writes the status change, audit event and follow-up job together', async () => {
    const task = await createTask();
    const scheduledAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
    await harness.app.inject({
      method: 'POST',
      url: `/v1/tasks/${task.id}/complete`,
      headers: bearer(member.token),
      payload: {
        follow_up: {
          channel: 'email',
          scheduled_at: scheduledAt,
          note: 'Check the folder is complete',
        },
      },
    });

    const db = harness.infra.database.db;
    const [audit] = await db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.action, 'task.completed'), eq(auditEvents.resourceId, task.id)));
    expect(audit!.metadata).toMatchObject({ follow_up: true });

    const [event] = await db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.eventType, 'task.completed'));
    expect(event!.payload).toMatchObject({
      taskId: task.id,
      followUp: {
        channel: 'email',
        scheduled_at: scheduledAt,
        note: 'Check the folder is complete',
      },
    });
  });

  it('refuses a follow-up on a channel the member has not enabled', async () => {
    const task = await createTask();
    const response = await harness.app.inject({
      method: 'POST',
      url: `/v1/tasks/${task.id}/complete`,
      headers: bearer(member.token),
      payload: {
        follow_up: {
          channel: 'sms',
          scheduled_at: new Date(Date.now() + 86_400_000).toISOString(),
        },
      },
    });
    expect(response.statusCode).toBe(422);
    const task2 = await harness.app.inject({
      method: 'GET',
      url: `/v1/tasks/${task.id}`,
      headers: bearer(member.token),
    });
    expect(task2.json().status).toBe('todo');
  });

  it('filters by goal and status list', async () => {
    const first = await createTask('First task here');
    await createTask('Second task here');
    await harness.app.inject({
      method: 'POST',
      url: `/v1/tasks/${first.id}/complete`,
      headers: bearer(member.token),
    });

    const open = await harness.app.inject({
      method: 'GET',
      url: `/v1/tasks?status=todo,in_progress&goal_id=${goalId}`,
      headers: bearer(member.token),
    });
    expect(open.json().data.map((task: { title: string }) => task.title)).toEqual([
      'Second task here',
    ]);

    const invalid = await harness.app.inject({
      method: 'GET',
      url: '/v1/tasks?status=done',
      headers: bearer(member.token),
    });
    expect(invalid.statusCode).toBe(422);
  });
});
