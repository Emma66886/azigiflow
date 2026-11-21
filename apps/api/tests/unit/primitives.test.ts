import { describe, expect, it } from 'vitest';
import { jitteredBackoff } from '../../src/infrastructure/queue/backoff.js';
import { signPayload, verifySignature } from '../../src/infrastructure/sms/signature.js';
import { estimateCostUsd } from '../../src/infrastructure/llm/pricing.js';
import { decodeCursor, encodeCursor, paginate } from '../../src/shared/http/cursor.js';

describe('jitteredBackoff', () => {
  const settings = { baseMs: 1_000, maxMs: 8_000 };

  it('grows exponentially and stays within half to full window', () => {
    for (const [attempt, window] of [
      [1, 1_000],
      [2, 2_000],
      [3, 4_000],
    ] as const) {
      expect(jitteredBackoff(attempt, settings, () => 0)).toBe(window / 2);
      expect(jitteredBackoff(attempt, settings, () => 1)).toBe(window);
    }
  });

  it('is capped at the maximum', () => {
    expect(jitteredBackoff(10, settings, () => 1)).toBe(8_000);
  });
});

describe('webhook signatures', () => {
  const secret = 'test-secret-value-123';
  const body = JSON.stringify({ event_id: 'evt_1', status: 'delivered' });
  const now = 1_800_000_000;

  it('accepts a correctly signed body', () => {
    expect(verifySignature(secret, signPayload(secret, body, now), body, now)).toBe(true);
  });

  it('rejects a tampered body, a wrong secret, a stale timestamp and a missing header', () => {
    const header = signPayload(secret, body, now);
    expect(verifySignature(secret, header, body.replace('delivered', 'failed'), now)).toBe(false);
    expect(verifySignature('another-secret-value', header, body, now)).toBe(false);
    expect(verifySignature(secret, header, body, now + 10 * 60)).toBe(false);
    expect(verifySignature(secret, undefined, body, now)).toBe(false);
    expect(verifySignature(secret, 't=abc,v1=zz', body, now)).toBe(false);
  });
});

describe('cursor pagination', () => {
  const rows = Array.from({ length: 4 }, (_, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index}`,
    createdAt: new Date(Date.UTC(2026, 10, 21, 12, index)),
  }));

  it('round-trips a cursor', () => {
    const cursor = { id: rows[1]!.id, createdAt: rows[1]!.createdAt };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it('returns a next cursor only when there are more rows', () => {
    const page = paginate(rows, 3);
    expect(page.items).toHaveLength(3);
    expect(page.page.has_more).toBe(true);
    expect(decodeCursor(page.page.next_cursor!)!.id).toBe(rows[2]!.id);
    expect(paginate(rows, 10).page).toEqual({ next_cursor: null, has_more: false });
  });

  it('rejects a forged cursor with a validation error', () => {
    expect(() => decodeCursor('bm90LWpzb24')).toThrowError(
      expect.objectContaining({ statusCode: 422 }),
    );
  });
});

describe('estimateCostUsd', () => {
  it('prices known models and returns zero for simulated ones', () => {
    expect(
      estimateCostUsd('claude-opus-5-5', { inputTokens: 1_000_000, outputTokens: 100_000 }),
    ).toBe(6);
    expect(estimateCostUsd('scripted-planner-v1', { inputTokens: 5_000, outputTokens: 500 })).toBe(
      0,
    );
  });
});
