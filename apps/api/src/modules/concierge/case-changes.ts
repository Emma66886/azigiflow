import type { Executor } from '../../infrastructure/database/client.js';
import {
  notify,
  type PgListener,
  type Subscription,
} from '../../infrastructure/database/listener.js';
import type { Actor } from '../../shared/context.js';
import type { CaseRecord } from './concierge.repository.js';

const CHANNEL = 'concierge_case_changes';

/**
 * Which case changed and who should hear about it. It carries ids only:
 * clients refetch through the normal endpoints, which apply the usual access
 * rules, so the feed never becomes a second path to case content.
 */
export interface CaseChange {
  caseId: string;
  memberId: string;
  /** False for activity only staff can see, such as an internal note. */
  memberVisible: boolean;
  /** Concierges whose view of the case changed, including a previous assignee. */
  staffIds: string[];
  /** True when the case is, or just was, in the unclaimed queue. */
  queue: boolean;
}

export type CaseViewer = Pick<Actor, 'userId' | 'role'>;

export function isVisibleTo(change: CaseChange, viewer: CaseViewer): boolean {
  switch (viewer.role) {
    case 'member':
      return change.memberVisible && change.memberId === viewer.userId;
    case 'concierge':
      return change.queue || change.staffIds.includes(viewer.userId);
    case 'admin':
      return true;
  }
}

/** Describes a staff update by comparing the case before and after it. */
export function changeBetween(before: CaseRecord, after: CaseRecord): CaseChange {
  return {
    caseId: after.id,
    memberId: after.memberId,
    memberVisible: before.status !== after.status || before.assignedTo !== after.assignedTo,
    staffIds: [...new Set([before.assignedTo, after.assignedTo].filter((id) => id !== null))],
    queue: before.status === 'open' || after.status === 'open',
  };
}

function parse(payload: string): CaseChange | null {
  try {
    const change = JSON.parse(payload) as CaseChange;
    return typeof change.caseId === 'string' && Array.isArray(change.staffIds) ? change : null;
  } catch {
    return null;
  }
}

export interface CaseChangeHandlers {
  onChange(caseId: string): void;
  /** Changes may have been missed; the subscriber should resubscribe and refetch. */
  onInterrupted(): void;
}

export class CaseChangeFeed {
  constructor(private readonly listener: PgListener) {}

  /** Call inside the transaction that makes the change; nothing is sent if it rolls back. */
  publish(executor: Executor, change: CaseChange) {
    return notify(executor, CHANNEL, change);
  }

  subscribe(viewer: CaseViewer, handlers: CaseChangeHandlers): Promise<Subscription> {
    return this.listener.subscribe(CHANNEL, {
      onMessage: (payload) => {
        const change = parse(payload);
        if (change && isVisibleTo(change, viewer)) handlers.onChange(change.caseId);
      },
      onInterrupted: handlers.onInterrupted,
    });
  }
}
