import type { UserRole } from './domain.js';

export interface Actor {
  userId: string;
  role: UserRole;
  sessionId: string;
}

/** Context for work started by an authenticated user. */
export interface RequestContext {
  actor: Actor;
  correlationId: string;
}

/** Context for work with no signed-in user behind it, such as queue jobs and webhooks. */
export interface SystemContext {
  actor: null;
  correlationId: string | null;
}

export type OperationContext = RequestContext | SystemContext;

export const systemContext = (correlationId: string | null = null): SystemContext => ({
  actor: null,
  correlationId,
});
