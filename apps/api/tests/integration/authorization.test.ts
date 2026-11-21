import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  createConversation,
  createHarness,
  login,
  registerMember,
  sendMessage,
  type TestHarness,
} from '../support/harness.js';

let harness: TestHarness;
let owner: { token: string; userId: string };
let intruder: { token: string };
const resources: Record<string, string> = {};

beforeAll(async () => {
  harness = await createHarness();
  await harness.reset();
  owner = await registerMember(harness.app, 'Owner');
  intruder = await registerMember(harness.app, 'Intruder');

  resources.conversation = await createConversation(harness.app, owner.token);
  const turn = await sendMessage(
    harness.app,
    owner.token,
    resources.conversation,
    'I want to make my home safer',
  );
  resources.goal = turn.json().plan.goals[0].id;
  resources.task = turn.json().plan.tasks[0].id;

  const reminder = await harness.app.inject({
    method: 'POST',
    url: '/v1/reminders',
    headers: bearer(owner.token),
    payload: {
      task_id: resources.task,
      channel: 'email',
      scheduled_at: new Date(Date.now() + 86_400_000).toISOString(),
    },
  });
  resources.reminder = reminder.json().id;

  const helpRequest = await harness.app.inject({
    method: 'POST',
    url: '/v1/concierge-cases',
    headers: bearer(owner.token),
    payload: { message: 'Please call me about the grab bars' },
  });
  resources.case = helpRequest.json().id;
});

afterAll(() => harness.close());

describe('cross-member access', () => {
  it.each([
    ['GET', () => `/v1/conversations/${resources.conversation}`],
    ['GET', () => `/v1/conversations/${resources.conversation}/messages`],
    ['DELETE', () => `/v1/conversations/${resources.conversation}`],
    ['GET', () => `/v1/goals/${resources.goal}`],
    ['PATCH', () => `/v1/goals/${resources.goal}`],
    ['GET', () => `/v1/tasks/${resources.task}`],
    ['PATCH', () => `/v1/tasks/${resources.task}`],
    ['POST', () => `/v1/tasks/${resources.task}/complete`],
    ['DELETE', () => `/v1/reminders/${resources.reminder}`],
    ['GET', () => `/v1/concierge-cases/${resources.case}`],
    ['GET', () => `/v1/resources/recommendations?goal_id=${resources.goal}`],
  ] as const)('%s %s returns 404 for another member', async (method, url) => {
    const response = await harness.app.inject({
      method,
      url: url(),
      headers: bearer(intruder.token),
      ...(method === 'PATCH' || method === 'POST' ? { payload: {} } : {}),
    });
    expect(response.statusCode).toBe(404);
  });

  it("cannot attach a task to another member's goal", async () => {
    const response = await harness.app.inject({
      method: 'POST',
      url: '/v1/tasks',
      headers: bearer(intruder.token),
      payload: { goal_id: resources.goal, title: 'Sneak a task in' },
    });
    expect(response.statusCode).toBe(404);
  });

  it("cannot post into another member's conversation", async () => {
    const response = await sendMessage(
      harness.app,
      intruder.token,
      resources.conversation!,
      'hello',
    );
    expect(response.statusCode).toBe(404);
  });

  it("only lists the caller's own records", async () => {
    const tasks = await harness.app.inject({
      method: 'GET',
      url: '/v1/tasks',
      headers: bearer(intruder.token),
    });
    const cases = await harness.app.inject({
      method: 'GET',
      url: '/v1/concierge-cases',
      headers: bearer(intruder.token),
    });
    expect(tasks.json().data).toEqual([]);
    expect(cases.json().data).toEqual([]);
  });
});

describe('role boundaries', () => {
  it('requires authentication on protected routes', async () => {
    const response = await harness.app.inject({ method: 'GET', url: '/v1/tasks' });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe('unauthorized');
  });

  it.each([
    ['GET', '/v1/concierge/cases'],
    ['GET', '/v1/audit-events'],
    ['GET', '/v1/admin/overview'],
    ['GET', '/v1/admin/users'],
  ] as const)('forbids members from %s %s', async (method, url) => {
    const response = await harness.app.inject({ method, url, headers: bearer(owner.token) });
    expect(response.statusCode).toBe(403);
  });

  it('keeps concierges out of administrator routes', async () => {
    const concierge = await login(harness.app, 'sam@example.com');
    for (const url of ['/v1/audit-events', '/v1/admin/overview', '/v1/concierge/cases?view=all']) {
      const response = await harness.app.inject({ method: 'GET', url, headers: bearer(concierge) });
      expect(response.statusCode, url).toBe(403);
    }
  });

  it('keeps concierges out of member data endpoints', async () => {
    const concierge = await login(harness.app, 'sam@example.com');
    const response = await harness.app.inject({
      method: 'GET',
      url: '/v1/tasks',
      headers: bearer(concierge),
    });
    expect(response.statusCode).toBe(403);
  });

  it('lets administrators search audit events', async () => {
    const admin = await login(harness.app, 'ops@example.com');
    const response = await harness.app.inject({
      method: 'GET',
      url: `/v1/audit-events?resource_type=concierge_case&resource_id=${resources.case}`,
      headers: bearer(admin),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().data.map((event: { action: string }) => event.action)).toContain(
      'case.created',
    );
  });
});
