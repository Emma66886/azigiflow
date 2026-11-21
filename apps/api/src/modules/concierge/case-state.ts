import type { CaseStatus } from '../../shared/domain.js';
import { conflict } from '../../shared/errors/app-error.js';

const TRANSITIONS: Record<CaseStatus, readonly CaseStatus[]> = {
  open: ['assigned', 'cancelled'],
  assigned: ['open', 'in_progress', 'waiting_on_member', 'resolved', 'cancelled'],
  in_progress: ['waiting_on_member', 'resolved', 'cancelled'],
  waiting_on_member: ['in_progress', 'resolved', 'cancelled'],
  resolved: ['in_progress'],
  cancelled: [],
};

export const ACTIVE_CASE_STATUSES: CaseStatus[] = [
  'open',
  'assigned',
  'in_progress',
  'waiting_on_member',
];

export function canTransitionCase(from: CaseStatus, to: CaseStatus) {
  return TRANSITIONS[from].includes(to);
}

export function assertCaseTransition(from: CaseStatus, to: CaseStatus) {
  if (!canTransitionCase(from, to)) {
    throw conflict(
      'invalid_transition',
      `A case that is ${from.replaceAll('_', ' ')} cannot move to ${to.replaceAll('_', ' ')}.`,
    );
  }
}
