import { describe, expect, it } from 'vitest';
import {
  changeBetween,
  isVisibleTo,
  type CaseChange,
} from '../../src/modules/concierge/case-changes.js';
import type { CaseRecord } from '../../src/modules/concierge/index.js';

const MEMBER = 'member-1';
const SAM = 'concierge-sam';
const LEE = 'concierge-lee';

const change = (overrides: Partial<CaseChange> = {}): CaseChange => ({
  caseId: 'case-1',
  memberId: MEMBER,
  memberVisible: true,
  staffIds: [SAM],
  queue: false,
  ...overrides,
});

const record = (overrides: Partial<CaseRecord> = {}): CaseRecord => ({
  id: 'case-1',
  memberId: MEMBER,
  conversationId: null,
  summary: 'Help with grab bars',
  reason: 'member_request',
  priority: 'normal',
  status: 'open',
  source: 'member',
  assignedTo: null,
  idempotencyKey: null,
  firstResponseAt: null,
  resolvedAt: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...overrides,
});

describe('case change visibility', () => {
  it('reaches the member only for their own case and only for what they can see', () => {
    expect(isVisibleTo(change(), { userId: MEMBER, role: 'member' })).toBe(true);
    expect(isVisibleTo(change(), { userId: 'member-2', role: 'member' })).toBe(false);
    expect(isVisibleTo(change({ memberVisible: false }), { userId: MEMBER, role: 'member' })).toBe(
      false,
    );
  });

  it('reaches concierges named on the change, or everyone for queue changes', () => {
    expect(isVisibleTo(change(), { userId: SAM, role: 'concierge' })).toBe(true);
    expect(isVisibleTo(change(), { userId: LEE, role: 'concierge' })).toBe(false);
    expect(isVisibleTo(change({ queue: true }), { userId: LEE, role: 'concierge' })).toBe(true);
  });

  it('reaches administrators for every case', () => {
    expect(
      isVisibleTo(change({ staffIds: [], memberVisible: false }), {
        userId: 'admin',
        role: 'admin',
      }),
    ).toBe(true);
  });
});

describe('describing a staff update', () => {
  it('treats a claim as leaving the queue and visible to the member', () => {
    const before = record();
    const after = record({ status: 'assigned', assignedTo: SAM });
    expect(changeBetween(before, after)).toEqual({
      caseId: 'case-1',
      memberId: MEMBER,
      memberVisible: true,
      staffIds: [SAM],
      queue: true,
    });
  });

  it('includes the previous assignee after a reassignment', () => {
    const before = record({ status: 'in_progress', assignedTo: SAM });
    const after = record({ status: 'in_progress', assignedTo: LEE });
    expect(changeBetween(before, after).staffIds).toEqual([SAM, LEE]);
    expect(changeBetween(before, after).queue).toBe(false);
  });

  it('keeps a priority change away from the member', () => {
    const before = record({ status: 'in_progress', assignedTo: SAM });
    const after = record({ status: 'in_progress', assignedTo: SAM, priority: 'high' });
    expect(changeBetween(before, after)).toMatchObject({ memberVisible: false, staffIds: [SAM] });
  });
});
