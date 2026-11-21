import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

beforeAll(async () => {
  harness = await createHarness();
});
beforeEach(async () => {
  await harness.reset();
  member = await registerMember(harness.app);
});
afterAll(() => harness.close());

const facts = async () =>
  (
    await harness.app.inject({ method: 'GET', url: '/v1/me/facts', headers: bearer(member.token) })
  ).json().data;

describe('remembered details', () => {
  it('captures stated facts from conversation and lets the member correct and delete them', async () => {
    const conversationId = await createConversation(harness.app, member.token);
    await sendMessage(
      harness.app,
      member.token,
      conversationId,
      'I live alone and I want to make my home safer',
    );
    const [fact] = await facts();
    expect(fact).toMatchObject({
      key: 'living_situation',
      value: 'Lives alone',
      source: 'assistant',
    });

    const corrected = await harness.app.inject({
      method: 'PATCH',
      url: `/v1/me/facts/${fact.id}`,
      headers: bearer(member.token),
      payload: { value: 'Lives with a lodger' },
    });
    expect(corrected.json()).toMatchObject({
      value: 'Lives with a lodger',
      source: 'member',
      expires_at: null,
    });

    // A later conversation must not overwrite the member's correction.
    await sendMessage(harness.app, member.token, conversationId, 'I live alone these days');
    expect((await facts())[0].value).toBe('Lives with a lodger');

    const deleted = await harness.app.inject({
      method: 'DELETE',
      url: `/v1/me/facts/${fact.id}`,
      headers: bearer(member.token),
    });
    expect(deleted.statusCode).toBe(204);
    expect(await facts()).toEqual([]);
  });

  it('stops remembering and forgets inferred facts when personalisation is turned off', async () => {
    const conversationId = await createConversation(harness.app, member.token);
    await sendMessage(harness.app, member.token, conversationId, 'I live alone');
    expect(await facts()).toHaveLength(1);

    await harness.app.inject({
      method: 'PATCH',
      url: '/v1/me',
      headers: bearer(member.token),
      payload: { personalization_opt_in: false },
    });
    expect(await facts()).toEqual([]);

    await sendMessage(
      harness.app,
      member.token,
      conversationId,
      'I live alone and I no longer drive',
    );
    expect(await facts()).toEqual([]);
  });

  it('only accepts allow-listed fact keys', async () => {
    const response = await harness.app.inject({
      method: 'POST',
      url: '/v1/me/facts',
      headers: bearer(member.token),
      payload: { key: 'medical_history', value: 'Diabetes' },
    });
    expect(response.statusCode).toBe(422);
  });
});

describe('profile and consent', () => {
  it('requires a phone number before SMS can be enabled', async () => {
    const response = await harness.app.inject({
      method: 'PATCH',
      url: '/v1/me',
      headers: bearer(member.token),
      payload: { sms_opt_in: true },
    });
    expect(response.statusCode).toBe(422);
    expect(response.json().error.details[0].field).toBe('phone');

    const ok = await harness.app.inject({
      method: 'PATCH',
      url: '/v1/me',
      headers: bearer(member.token),
      payload: { sms_opt_in: true, phone: '+15550100999', display_name: 'Renamed Member' },
    });
    expect(ok.json()).toMatchObject({
      user: { display_name: 'Renamed Member' },
      profile: { sms_opt_in: true },
    });
  });

  it('audits consent changes without storing the values of other fields', async () => {
    await harness.app.inject({
      method: 'PATCH',
      url: '/v1/me',
      headers: bearer(member.token),
      payload: { email_opt_in: false },
    });
    const admin = await login(harness.app, 'ops@example.com');
    const audit = await harness.app.inject({
      method: 'GET',
      url: `/v1/audit-events?action=profile.consent_updated&resource_id=${member.userId}`,
      headers: bearer(admin),
    });
    expect(audit.json().data[0].metadata).toMatchObject({
      changed: ['emailOptIn'],
      emailOptIn: false,
    });
  });
});

describe('data export', () => {
  it('returns everything held about the member and records the export', async () => {
    const conversationId = await createConversation(harness.app, member.token);
    await sendMessage(harness.app, member.token, conversationId, 'I want to make my home safer');

    const response = await harness.app.inject({
      method: 'GET',
      url: '/v1/me/export',
      headers: bearer(member.token),
    });
    expect(response.headers['content-disposition']).toContain('aggiflow-export.json');
    const data = response.json();
    expect(data.account).not.toHaveProperty('passwordHash');
    expect(data.conversations[0].messages).toHaveLength(2);
    expect(data.goals).toHaveLength(1);
    expect(data.tasks.length).toBeGreaterThan(0);

    const admin = await login(harness.app, 'ops@example.com');
    const audit = await harness.app.inject({
      method: 'GET',
      url: '/v1/audit-events?action=member.data_exported',
      headers: bearer(admin),
    });
    expect(audit.json().data).toHaveLength(1);
  });
});
