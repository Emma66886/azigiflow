import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { outboxEvents } from '../../src/infrastructure/database/schema/index.js';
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
let member: { token: string; userId: string };
let sam: string;
let lee: string;
let admin: string;

beforeAll(async () => {
  harness = await createHarness();
});
beforeEach(async () => {
  await harness.reset();
  member = await registerMember(harness.app, 'Pat Example');
  [sam, lee, admin] = await Promise.all([
    login(harness.app, 'sam@example.com'),
    login(harness.app, 'lee@example.com'),
    login(harness.app, 'ops@example.com'),
  ]);
});
afterAll(() => harness.close());

async function openCase() {
  const conversationId = await createConversation(harness.app, member.token);
  await sendMessage(harness.app, member.token, conversationId, 'I want to make my home safer');
  const response = await harness.app.inject({
    method: 'POST',
    url: '/v1/concierge-cases',
    headers: { ...bearer(member.token), 'idempotency-key': 'help-request-0001' },
    payload: {
      conversation_id: conversationId,
      message: 'Could someone help me arrange the grab bars?',
    },
  });
  expect(response.statusCode).toBe(201);
  return response.json();
}

const patch = (token: string, id: string, payload: Record<string, unknown>) =>
  harness.app.inject({
    method: 'PATCH',
    url: `/v1/concierge/cases/${id}`,
    headers: bearer(token),
    payload,
  });

describe('help requests', () => {
  it('creates one case per idempotency key with the conversation as context', async () => {
    const created = await openCase();
    const replay = await harness.app.inject({
      method: 'POST',
      url: '/v1/concierge-cases',
      headers: { ...bearer(member.token), 'idempotency-key': 'help-request-0001' },
      payload: {
        conversation_id: created.conversation_id,
        message: 'Could someone help me arrange the grab bars?',
      },
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().id).toBe(created.id);

    const list = await harness.app.inject({
      method: 'GET',
      url: '/v1/concierge-cases',
      headers: bearer(member.token),
    });
    expect(list.json().data).toHaveLength(1);
    expect(created).toMatchObject({ reason: 'member_request', status: 'open', source: 'member' });
  });
});

describe('concierge workflow', () => {
  it('shows only the summary until a concierge claims the case', async () => {
    const created = await openCase();
    const queue = await harness.app.inject({
      method: 'GET',
      url: '/v1/concierge/cases?view=queue',
      headers: bearer(sam),
    });
    expect(queue.json().data).toEqual([
      expect.objectContaining({ id: created.id, member_name: 'Pat Example' }),
    ]);

    const preview = await harness.app.inject({
      method: 'GET',
      url: `/v1/concierge/cases/${created.id}`,
      headers: bearer(sam),
    });
    expect(preview.json()).toMatchObject({ context_available: false, messages: null });

    await patch(sam, created.id, { action: 'claim' });
    const detail = await harness.app.inject({
      method: 'GET',
      url: `/v1/concierge/cases/${created.id}`,
      headers: bearer(sam),
    });
    expect(detail.json().context_available).toBe(true);
    expect(detail.json().messages.length).toBeGreaterThan(0);
    expect(detail.json().member).toEqual({
      display_name: 'Pat Example',
      timezone: 'America/New_York',
    });
  });

  it('lets only one concierge claim a case and hides it from the others', async () => {
    const created = await openCase();
    const [first, second] = await Promise.all([
      patch(sam, created.id, { action: 'claim' }),
      patch(lee, created.id, { action: 'claim' }),
    ]);
    expect([first.statusCode, second.statusCode].sort()).toEqual([200, 409]);

    const loser = first.statusCode === 409 ? sam : lee;
    const hidden = await harness.app.inject({
      method: 'GET',
      url: `/v1/concierge/cases/${created.id}`,
      headers: bearer(loser),
    });
    expect(hidden.statusCode).toBe(404);
    const update = await patch(loser, created.id, { status: 'resolved' });
    expect(update.statusCode).toBe(403);
  });

  it('shares member updates with the member and keeps internal notes private', async () => {
    const created = await openCase();
    await patch(sam, created.id, { action: 'claim' });

    for (const [type, body] of [
      ['internal', 'Member prefers morning calls.'],
      ['member_update', 'Hi Pat, I have found two local handymen and will call you tomorrow.'],
    ]) {
      const response = await harness.app.inject({
        method: 'POST',
        url: `/v1/concierge/cases/${created.id}/notes`,
        headers: bearer(sam),
        payload: { type, body },
      });
      expect(response.statusCode).toBe(201);
    }
    await patch(sam, created.id, { status: 'in_progress' });

    const memberView = await harness.app.inject({
      method: 'GET',
      url: `/v1/concierge-cases/${created.id}`,
      headers: bearer(member.token),
    });
    expect(memberView.json()).toMatchObject({
      status: 'in_progress',
      assignee_name: 'Sam Rivera',
      can_reply: true,
    });
    expect(memberView.json().messages).toEqual([
      expect.objectContaining({
        from: 'concierge',
        author_name: 'Sam Rivera',
        body: 'Hi Pat, I have found two local handymen and will call you tomorrow.',
      }),
    ]);

    const updates = await harness.infra.database.db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.eventType, 'case.member_update'));
    expect(updates).toHaveLength(2);
  });

  it('records first response time and enforces the case lifecycle', async () => {
    const created = await openCase();
    const tooEarly = await patch(sam, created.id, { status: 'in_progress' });
    expect(tooEarly.statusCode).toBe(403);

    await patch(sam, created.id, { action: 'claim' });
    const invalid = await patch(sam, created.id, { status: 'open' });
    expect(invalid.statusCode).toBe(200);
    await patch(sam, created.id, { action: 'claim' });
    await patch(sam, created.id, { status: 'in_progress' });
    const resolved = await patch(sam, created.id, { status: 'resolved' });
    expect(resolved.json().resolved_at).not.toBeNull();

    const list = await harness.app.inject({
      method: 'GET',
      url: '/v1/concierge/cases?view=all',
      headers: bearer(admin),
    });
    expect(list.json().data[0].first_response_at).not.toBeNull();
  });

  it('allows administrators to assign cases to an active concierge only', async () => {
    const created = await openCase();
    const staff = await harness.app.inject({
      method: 'GET',
      url: '/v1/admin/users',
      headers: bearer(admin),
    });
    const leeAccount = staff
      .json()
      .data.find((user: { email: string }) => user.email === 'lee@example.com');
    const adminAccount = staff
      .json()
      .data.find((user: { email: string }) => user.email === 'ops@example.com');

    const toAdmin = await patch(admin, created.id, { assignee_id: adminAccount.id });
    expect(toAdmin.statusCode).toBe(422);

    const assigned = await patch(admin, created.id, { assignee_id: leeAccount.id });
    expect(assigned.json().status).toBe('assigned');
    const byConcierge = await patch(sam, created.id, { assignee_id: leeAccount.id });
    expect(byConcierge.statusCode).toBe(403);
  });
});

const reply = (token: string, id: string, body: string, idempotencyKey?: string) =>
  harness.app.inject({
    method: 'POST',
    url: `/v1/concierge-cases/${id}/replies`,
    headers: { ...bearer(token), ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}) },
    payload: { body },
  });

const staffView = (token: string, id: string) =>
  harness.app.inject({ method: 'GET', url: `/v1/concierge/cases/${id}`, headers: bearer(token) });

describe('member replies', () => {
  it('lets the member answer their concierge in one thread', async () => {
    const created = await openCase();
    await patch(sam, created.id, { action: 'claim' });
    await harness.app.inject({
      method: 'POST',
      url: `/v1/concierge/cases/${created.id}/notes`,
      headers: bearer(sam),
      payload: { type: 'member_update', body: 'Which day works best for a visit?' },
    });

    const response = await reply(member.token, created.id, '  Thursday morning, please.  ');
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      from: 'member',
      author_name: null,
      body: 'Thursday morning, please.',
    });

    const memberView = await harness.app.inject({
      method: 'GET',
      url: `/v1/concierge-cases/${created.id}`,
      headers: bearer(member.token),
    });
    expect(
      memberView
        .json()
        .messages.map((entry: { from: string; body: string }) => [entry.from, entry.body]),
    ).toEqual([
      ['concierge', 'Which day works best for a visit?'],
      ['member', 'Thursday morning, please.'],
    ]);

    const detail = await staffView(sam, created.id);
    expect(detail.json().notes.at(-1)).toMatchObject({
      type: 'member_reply',
      author_name: 'Pat Example',
      body: 'Thursday morning, please.',
    });

    const notifications = await harness.infra.database.db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.eventType, 'case.member_replied'));
    expect(notifications).toHaveLength(1);
  });

  it('moves a case that was waiting on the member back to in progress', async () => {
    const created = await openCase();
    await patch(sam, created.id, { action: 'claim' });
    await patch(sam, created.id, { status: 'in_progress' });
    await patch(sam, created.id, { status: 'waiting_on_member' });

    await reply(member.token, created.id, 'Sorry for the delay, the landlord said yes.');

    const detail = await staffView(sam, created.id);
    expect(detail.json().status).toBe('in_progress');
  });

  it('keeps replies on an unclaimed case from concierges who have not claimed it', async () => {
    const created = await openCase();
    await reply(member.token, created.id, 'I can also send photos of the bathroom.');

    const preview = await staffView(lee, created.id);
    expect(preview.json().notes.map((note: { type: string }) => note.type)).toEqual(['system']);
    const notifications = await harness.infra.database.db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.eventType, 'case.member_replied'));
    expect(notifications).toHaveLength(0);
  });

  it('stores a retried reply once and rejects a reused key with a different message', async () => {
    const created = await openCase();
    const first = await reply(member.token, created.id, 'Mornings are best.', 'reply-key-0001');
    const retry = await reply(member.token, created.id, 'Mornings are best.', 'reply-key-0001');
    expect(first.statusCode).toBe(201);
    expect(retry.statusCode).toBe(200);
    expect(retry.headers['idempotent-replayed']).toBe('true');
    expect(retry.json().id).toBe(first.json().id);

    const reused = await reply(member.token, created.id, 'Evenings are best.', 'reply-key-0001');
    expect(reused.statusCode).toBe(422);
    expect(reused.json().error.code).toBe('idempotency_key_reused');
  });

  it('refuses replies to closed requests and from other members', async () => {
    const created = await openCase();
    const other = await registerMember(harness.app, 'Someone Else');
    const intruder = await reply(other.token, created.id, 'Hello?');
    expect(intruder.statusCode).toBe(404);

    await patch(sam, created.id, { action: 'claim' });
    await patch(sam, created.id, { status: 'resolved' });
    const closed = await reply(member.token, created.id, 'One more thing.');
    expect(closed.statusCode).toBe(409);
    expect(closed.json().error.code).toBe('case_closed');

    const memberView = await harness.app.inject({
      method: 'GET',
      url: `/v1/concierge-cases/${created.id}`,
      headers: bearer(member.token),
    });
    expect(memberView.json().can_reply).toBe(false);
  });

  it('lets concierges, not members, open the staff event stream', async () => {
    const asMember = await harness.app.inject({
      method: 'GET',
      url: '/v1/concierge/events',
      headers: bearer(member.token),
    });
    expect(asMember.statusCode).toBe(403);
    const anonymous = await harness.app.inject({
      method: 'GET',
      url: '/v1/concierge-cases/events',
    });
    expect(anonymous.statusCode).toBe(401);
  });
});
