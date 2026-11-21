import type { TaskStatus } from '../../shared/domain.js';
import { conflict } from '../../shared/errors/app-error.js';

const TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  todo: ['in_progress', 'completed', 'cancelled'],
  in_progress: ['todo', 'completed', 'cancelled'],
  completed: ['todo'],
  cancelled: ['todo'],
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: TaskStatus, to: TaskStatus) {
  if (!canTransition(from, to)) {
    throw conflict(
      'invalid_transition',
      `A task that is ${from.replace('_', ' ')} cannot be moved to ${to.replace('_', ' ')}.`,
    );
  }
}
