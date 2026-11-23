import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  createHarness,
  login,
  openEventStream,
  registerMember,
  waitFor,
  type EventStreamReader,
  type TestHarness,
} from '../support/harness.js';

let harness: TestHarness;
let baseUrl: string;
let sam: string;
let lee: string;
const open: EventStreamReader[] = [];

beforeAll(async () => {
  harness = await createHarness();
  baseUrl = await harness.app.listen({ host: '127.0.0.1', port: 0 });
});
beforeEach(async () => {
  await harness.reset();
  [sam, lee] = await Promise.all([
    login(harness.app, 'sam@example.com'),
    login(harness.app, 'lee@example.com'),
  ]);
});
afterEach(() => {
  for (const stream of open.splice(0)) stream.close();
});
afterAll(() => harness.close());

async function subscribe(path: string, token: string) {
  const stream = await openEventStream(baseUrl, path, token);
  open.push(stream);
  expect(await stream.next()).toEqual({ event: 'ready', data: {} });
  return stream;
}

const memberStream = (token: string) => subscribe('/v1/concierge-cases/events', token);
const staffStream = (token: string) => subscribe('/v1/concierge/events', token);
const changed = (caseId: string) => ({ event: 'case.changed', data: { case_id: caseId } });

async function openCase(token: string, message = 'Could someone help me arrange the grab bars?') {
  const response = await harness.app.inject({
    method: 'POST',
    url: '/v1/concierge-cases',
    headers: bearer(token),
    payload: { message },
  });
  return response.json().id as string;
}

const claim = (token: string, id: string) =>
  harness.app.inject({
    method: 'PATCH',
    url: `/v1/concierge/cases/${id}`,
    headers: bearer(token),
    payload: { action: 'claim' },
  });

const note = (token: string, id: string, type: 'internal' | 'member_update', body: string) =>
  harness.app.inject({
    method: 'POST',
    url: `/v1/concierge/cases/${id}/notes`,
    headers: bearer(token),
    payload: { type, body },
  });

const reply = (token: string, id: string, body: string) =>
  harness.app.inject({
    method: 'POST',
    url: `/v1/concierge-cases/${id}/replies`,
    headers: bearer(token),
    payload: { body },
  });

describe('live case updates', () => {
  it('tells the member and the assigned concierge about each new message', async () => {
    const member = await registerMember(harness.app, 'Pat Example');
    const caseId = await openCase(member.token);
    await claim(sam, caseId);
    const [forMember, forSam] = await Promise.all([memberStream(member.token), staffStream(sam)]);

    await note(sam, caseId, 'member_update', 'Which day works best for a visit?');
    expect(await forMember.next()).toEqual(changed(caseId));
    expect(await forSam.next()).toEqual(changed(caseId));

    await reply(member.token, caseId, 'Thursday morning, please.');
    expect(await forSam.next()).toEqual(changed(caseId));
    expect(await forMember.next()).toEqual(changed(caseId));
  });

  it('keeps each change away from people it does not concern', async () => {
    const pat = await registerMember(harness.app, 'Pat Example');
    const kim = await registerMember(harness.app, 'Kim Example');
    const patCase = await openCase(pat.token);
    const kimCase = await openCase(kim.token, 'I need help sorting out my bus pass.');
    const [forKim, forLee] = await Promise.all([memberStream(kim.token), staffStream(lee)]);

    // Notifications arrive in commit order, so each stream's next event shows
    // whether anything in between was delivered when it should not have been.
    await claim(sam, patCase);
    await reply(pat.token, patCase, 'Thank you, mornings suit me.');
    await note(sam, patCase, 'internal', 'Member prefers morning visits.');
    await claim(sam, kimCase);

    expect(await forLee.next()).toEqual(changed(patCase));
    expect(await forLee.next()).toEqual(changed(kimCase));
    expect(await forKim.next()).toEqual(changed(kimCase));
  });

  it('only announces changes that commit', async () => {
    const member = await registerMember(harness.app, 'Pat Example');
    const caseId = await openCase(member.token);
    const forMember = await memberStream(member.token);

    await harness.infra.database.db
      .transaction(async (tx) => {
        await harness.modules.caseChanges.publish(tx, {
          caseId: '00000000-0000-4000-8000-000000000000',
          memberId: member.userId,
          memberVisible: true,
          staffIds: [],
          queue: false,
        });
        throw new Error('roll back');
      })
      .catch(() => undefined);
    await reply(member.token, caseId, 'Is there any news?');

    expect(await forMember.next()).toEqual(changed(caseId));
  });

  it('ends streams when the database connection drops, and recovers on reconnect', async () => {
    const member = await registerMember(harness.app, 'Pat Example');
    const caseId = await openCase(member.token);
    const first = await memberStream(member.token);

    await harness.infra.database.db.execute(sql`
      select pg_terminate_backend(pid) from pg_stat_activity
      where datname = current_database() and query like 'LISTEN %'`);
    expect(await first.next()).toBeNull();

    const second = await waitFor(() => memberStream(member.token).catch(() => null));
    await reply(member.token, caseId, 'Are you still there?');
    expect(await second.next()).toEqual(changed(caseId));
  });
});
