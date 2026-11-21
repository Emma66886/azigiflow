import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  createHarness,
  login,
  registerMember,
  type TestHarness,
} from '../support/harness.js';

let harness: TestHarness;

beforeAll(async () => {
  harness = await createHarness();
});
beforeEach(() => harness.reset());
afterAll(() => harness.close());

describe('authentication', () => {
  it('registers a member, sets an httpOnly session cookie and returns the profile', async () => {
    const response = await harness.app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        email: 'New.Person@Example.com',
        password: 'correct-horse-battery',
        display_name: 'New Person',
      },
    });

    expect(response.statusCode).toBe(201);
    const cookie = response.cookies.find((item) => item.name === 'aggiflow_session');
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });

    const me = await harness.app.inject({
      method: 'GET',
      url: '/v1/me',
      cookies: { aggiflow_session: cookie!.value },
    });
    expect(me.json()).toMatchObject({
      user: { email: 'new.person@example.com', role: 'member', status: 'active' },
      profile: { timezone: 'UTC', email_opt_in: true },
    });
  });

  it('ignores a role supplied at registration', async () => {
    const response = await harness.app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        email: 'sneaky@example.com',
        password: 'correct-horse-battery',
        display_name: 'Sneaky',
        role: 'admin',
      },
    });
    expect(response.json().user.role).toBe('member');
  });

  it('rejects duplicate emails with 409', async () => {
    const response = await harness.app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: {
        email: 'rosa@example.com',
        password: 'correct-horse-battery',
        display_name: 'Rosa',
      },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('email_taken');
  });

  it('returns a consistent validation envelope with field details and the request id', async () => {
    const response = await harness.app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      headers: { 'x-request-id': 'req-validation-test' },
      payload: { email: 'not-an-email', password: 'short', display_name: '' },
    });
    expect(response.statusCode).toBe(422);
    const { error } = response.json();
    expect(error).toMatchObject({ code: 'validation_failed', request_id: 'req-validation-test' });
    expect(error.details.map((detail: { field: string }) => detail.field).sort()).toEqual([
      'display_name',
      'email',
      'password',
    ]);
  });

  it('does not reveal whether an email exists on failed login', async () => {
    const wrongPassword = await harness.app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'rosa@example.com', password: 'wrong-password' },
    });
    const unknownEmail = await harness.app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: 'nobody@example.com', password: 'wrong-password' },
    });
    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownEmail.statusCode).toBe(401);
    expect(wrongPassword.json().error.message).toBe(unknownEmail.json().error.message);
  });

  it('revokes the session on logout', async () => {
    const token = await login(harness.app, 'rosa@example.com');
    await harness.app.inject({ method: 'POST', url: '/v1/auth/logout', headers: bearer(token) });
    const me = await harness.app.inject({ method: 'GET', url: '/v1/me', headers: bearer(token) });
    expect(me.statusCode).toBe(401);
  });

  it('stops existing sessions working as soon as an account is deactivated', async () => {
    const member = await registerMember(harness.app);
    const admin = await login(harness.app, 'ops@example.com');

    const deactivate = await harness.app.inject({
      method: 'PATCH',
      url: `/v1/admin/users/${member.userId}`,
      headers: bearer(admin),
      payload: { status: 'deactivated' },
    });
    expect(deactivate.statusCode).toBe(200);

    const me = await harness.app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: bearer(member.token),
    });
    expect(me.statusCode).toBe(401);

    const relogin = await harness.app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: member.email, password: 'correct-horse-battery' },
    });
    expect(relogin.statusCode).toBe(403);
  });
});
