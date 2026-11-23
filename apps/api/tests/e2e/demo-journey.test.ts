import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startWorkerRuntime, type WorkerRuntime } from '../../src/worker-runtime.js';
import {
  bearer,
  createConversation,
  createHarness,
  login,
  parseSse,
  sendMessage,
  waitFor,
  type TestHarness,
} from '../support/harness.js';

/**
 * The demo scenario from the PRD, end to end: a fictional member asks for
 * help, gets a validated plan, completes a task, receives a reminder, asks
 * for a person, and a concierge picks the case up. A provider failure along
 * the way is retried and visible in metrics.
 */
let harness: TestHarness;
let runtime: WorkerRuntime;

beforeAll(async () => {
  harness = await createHarness();
  await harness.reset();
  runtime = startWorkerRuntime(harness.infra, harness.modules, { pollIntervalMs: 25 });
});
afterAll(async () => {
  await runtime.stop();
  await harness.close();
});

describe('demo journey', () => {
  it('goes from a request to a plan, a reminder and a concierge handoff', async () => {
    const rosa = await login(harness.app, 'rosa@example.com');
    const conversationId = await createConversation(harness.app, rosa);

    // 1-3. Natural-language request, streamed response, validated plan.
    await harness.faults.arm('llm', 'unavailable', 1);
    const turn = await sendMessage(
      harness.app,
      rosa,
      conversationId,
      'I am 67 and live alone. I want to make my home safer and arrange a routine checkup next week.',
      { stream: true, idempotencyKey: 'demo-journey-turn-1' },
    );
    const completed = parseSse(turn.body).at(-1)!;
    expect(completed.event).toBe('assistant.completed');
    const plan = (
      completed.data as {
        plan: { goals: { title: string }[]; tasks: { id: string; title: string }[] };
      }
    ).plan;
    expect(plan.goals.map((goal) => goal.title)).toEqual([
      'Make the home safer',
      'Arrange a routine healthcare appointment',
    ]);

    // 4. View and complete a task, asking for a follow-up shortly after.
    const tasks = await harness.app.inject({
      method: 'GET',
      url: '/v1/tasks?status=todo',
      headers: bearer(rosa),
    });
    expect(tasks.json().data.length).toBe(plan.tasks.length);
    const first = plan.tasks[0]!;
    const done = await harness.app.inject({
      method: 'POST',
      url: `/v1/tasks/${first.id}/complete`,
      headers: bearer(rosa),
      payload: {
        follow_up: {
          channel: 'email',
          scheduled_at: new Date(Date.now() + 500).toISOString(),
          note: null,
        },
      },
    });
    expect(done.json().status).toBe('completed');

    // 5. Schedule a reminder for another task; the worker delivers both.
    const second = plan.tasks[1]!;
    await harness.app.inject({
      method: 'POST',
      url: '/v1/reminders',
      headers: { ...bearer(rosa), 'idempotency-key': 'demo-journey-reminder' },
      payload: { task_id: second.id, channel: 'email', scheduled_at: new Date().toISOString() },
    });
    const delivered = await waitFor(async () => {
      const response = await harness.app.inject({
        method: 'GET',
        url: '/v1/reminders',
        headers: bearer(rosa),
      });
      const rows = response.json().data as { status: string; kind: string }[];
      return rows.length === 2 && rows.every((row) => row.status === 'sent') ? rows : null;
    });
    expect(delivered.map((row) => row.kind).sort()).toEqual(['follow_up', 'task_due']);

    // 6. Ask for a person; a case is created with a useful summary.
    const help = await sendMessage(
      harness.app,
      rosa,
      conversationId,
      'Can I talk to a real person about the grab bars?',
    );
    const caseId = help.json().escalation.case_id as string;

    // 7. A concierge reviews and updates the case; Rosa sees the update.
    const sam = await login(harness.app, 'sam@example.com');
    const queue = await harness.app.inject({
      method: 'GET',
      url: '/v1/concierge/cases?view=queue',
      headers: bearer(sam),
    });
    const queued = queue.json().data.find((item: { id: string }) => item.id === caseId);
    expect(queued.summary).toContain('grab bars');

    await harness.app.inject({
      method: 'PATCH',
      url: `/v1/concierge/cases/${caseId}`,
      headers: bearer(sam),
      payload: { action: 'claim' },
    });
    await harness.app.inject({
      method: 'POST',
      url: `/v1/concierge/cases/${caseId}/notes`,
      headers: bearer(sam),
      payload: {
        type: 'member_update',
        body: 'Hi Rosa, I will call you this afternoon about the grab bars.',
      },
    });
    await harness.app.inject({
      method: 'PATCH',
      url: `/v1/concierge/cases/${caseId}`,
      headers: bearer(sam),
      payload: { status: 'in_progress' },
    });

    const memberView = await harness.app.inject({
      method: 'GET',
      url: `/v1/concierge-cases/${caseId}`,
      headers: bearer(rosa),
    });
    expect(memberView.json()).toMatchObject({ status: 'in_progress', assignee_name: 'Sam Rivera' });

    // 8. Rosa answers in the same thread, and Sam is emailed that she replied.
    const answer = await harness.app.inject({
      method: 'POST',
      url: `/v1/concierge-cases/${caseId}/replies`,
      headers: { ...bearer(rosa), 'idempotency-key': 'demo-journey-reply-1' },
      payload: { body: 'This afternoon works. Please call my mobile.' },
    });
    expect(answer.statusCode).toBe(201);

    const emails = await waitFor(async () => {
      const subjects = harness.email.sent.map((message) => message.subject);
      const updates = subjects.filter((subject) => subject === 'An update on your help request');
      return updates.length === 2 && subjects.includes('A member replied on your case')
        ? harness.email.sent
        : null;
    });
    expect(emails.map((message) => message.subject)).toContain(
      'New normal case in the concierge queue',
    );
    const replyEmail = emails.find(
      (message) => message.subject === 'A member replied on your case',
    );
    expect(replyEmail?.to).toBe('sam@example.com');
    expect(replyEmail?.text).not.toContain('call my mobile');

    // 9. The injected provider failure was retried and shows up in metrics and the overview.
    const metrics = await harness.app.inject({ method: 'GET', url: '/metrics' });
    expect(metrics.body).toMatch(
      /aggiflow_llm_requests_total\{[^}]*outcome="unavailable"[^}]*\} 1/,
    );
    const admin = await login(harness.app, 'ops@example.com');
    const overview = await harness.app.inject({
      method: 'GET',
      url: '/v1/admin/overview',
      headers: bearer(admin),
    });
    expect(overview.json().llm.retried_runs).toBe(1);
    expect(overview.json().escalations.by_reason).toMatchObject({ member_request: 1 });
  });
});
