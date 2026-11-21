import { describe, expect, it } from 'vitest';
import { canTransitionCase } from '../../src/modules/concierge/case-state.js';
import { assertTransition, canTransition } from '../../src/modules/tasks/task-state.js';
import { type AppError } from '../../src/shared/errors/app-error.js';

describe('task lifecycle', () => {
  it.each([
    ['todo', 'in_progress'],
    ['todo', 'completed'],
    ['in_progress', 'completed'],
    ['completed', 'todo'],
    ['cancelled', 'todo'],
  ] as const)('allows %s to %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it.each([
    ['completed', 'completed'],
    ['completed', 'in_progress'],
    ['cancelled', 'completed'],
  ] as const)('rejects %s to %s with a 409', (from, to) => {
    expect(() => assertTransition(from, to)).toThrowError(
      expect.objectContaining({ statusCode: 409, code: 'invalid_transition' }) as AppError,
    );
  });
});

describe('concierge case lifecycle', () => {
  it('follows claim, work and resolve', () => {
    expect(canTransitionCase('open', 'assigned')).toBe(true);
    expect(canTransitionCase('assigned', 'in_progress')).toBe(true);
    expect(canTransitionCase('in_progress', 'waiting_on_member')).toBe(true);
    expect(canTransitionCase('waiting_on_member', 'resolved')).toBe(true);
    expect(canTransitionCase('resolved', 'in_progress')).toBe(true);
  });

  it('cannot skip the claim or reopen a cancelled case', () => {
    expect(canTransitionCase('open', 'in_progress')).toBe(false);
    expect(canTransitionCase('cancelled', 'open')).toBe(false);
  });
});
