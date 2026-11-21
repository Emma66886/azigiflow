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

beforeAll(async () => {
  harness = await createHarness();
  await harness.reset();
});
afterAll(() => harness.close());

describe('observability', () => {
  it('propagates a caller correlation id into the response and logs', async () => {
    const response = await harness.app.inject({
      method: 'GET',
      url: '/health/live',
      headers: { 'x-request-id': 'trace-abc-12345' },
    });
    expect(response.headers['x-request-id']).toBe('trace-abc-12345');
    expect(harness.logs.text).toContain('"reqId":"trace-abc-12345"');
  });

  it('replaces malformed correlation ids instead of trusting them', async () => {
    const response = await harness.app.inject({
      method: 'GET',
      url: '/health/live',
      headers: { 'x-request-id': 'bad id with spaces\n' },
    });
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('reports dependency health', async () => {
    const response = await harness.app.inject({ method: 'GET', url: '/health/ready' });
    expect(response.json()).toMatchObject({
      status: 'ok',
      checks: [
        expect.objectContaining({ name: 'database', status: 'up' }),
        expect.objectContaining({ name: 'redis', status: 'up' }),
      ],
    });
  });

  it('never writes member message content or credentials to the logs', async () => {
    const member = await registerMember(harness.app);
    const conversationId = await createConversation(harness.app, member.token);
    const secret = 'My neighbour Bartholomew has my spare key';
    await sendMessage(
      harness.app,
      member.token,
      conversationId,
      `${secret}. I want to make my home safer.`,
    );

    expect(harness.logs.text).toContain('assistant turn completed');
    expect(harness.logs.text).not.toContain('Bartholomew');
    expect(harness.logs.text).not.toContain(member.token);
    expect(harness.logs.text).not.toContain('correct-horse-battery');
  });

  it('exposes request, model, proposal and queue metrics', async () => {
    const response = await harness.app.inject({ method: 'GET', url: '/metrics' });
    const body = response.body;
    for (const metric of [
      'aggiflow_http_request_duration_seconds',
      'aggiflow_llm_requests_total',
      'aggiflow_llm_tokens_total',
      'aggiflow_ai_proposals_total',
      'aggiflow_queue_depth',
    ]) {
      expect(body).toContain(metric);
    }
  });

  it('summarises operations for administrators', async () => {
    const admin = await login(harness.app, 'ops@example.com');
    const response = await harness.app.inject({
      method: 'GET',
      url: '/v1/admin/overview',
      headers: bearer(admin),
    });
    const overview = response.json();
    expect(overview.llm.runs).toBeGreaterThan(0);
    expect(overview.proposals.outcomes.accepted).toBeGreaterThan(0);
    expect(overview.http.sample_size).toBeGreaterThan(0);
    expect(overview.queue).toHaveProperty('outbox');
  });
});

describe('rate limiting', () => {
  it('returns the standard envelope with 429 once a limit is reached', async () => {
    const limited = await createHarness({
      env: { AUTH_RATE_LIMIT_PER_MINUTE: '2', QUEUE_PREFIX: 'aggiflow-test-limits' },
    });
    try {
      const attempt = () =>
        limited.app.inject({
          method: 'POST',
          url: '/v1/auth/login',
          payload: { email: 'x@example.com', password: 'nope' },
        });
      const statuses = [];
      for (let index = 0; index < 3; index += 1) statuses.push((await attempt()).statusCode);
      expect(statuses).toEqual([401, 401, 429]);
      const blocked = await attempt();
      expect(blocked.json().error.code).toBe('rate_limited');
    } finally {
      const keys = await limited.infra.redis.keys('aggiflow-test-limits:*');
      if (keys.length > 0) await limited.infra.redis.del(...keys);
      await limited.close();
    }
  });
});
