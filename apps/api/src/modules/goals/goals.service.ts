import type { Database, Executor } from '../../infrastructure/database/client.js';
import type { RequestContext } from '../../shared/context.js';
import type { GoalCategory, GoalStatus } from '../../shared/domain.js';
import { notFound } from '../../shared/errors/app-error.js';
import type { GoalPatch, GoalRecord, GoalsRepository } from './goals.repository.js';

export interface GoalInput {
  title: string;
  description: string;
  category: GoalCategory;
}

export interface GoalUpdate {
  title?: string;
  description?: string;
  category?: GoalCategory;
  status?: GoalStatus;
}

export class GoalsService {
  constructor(
    private readonly db: Database,
    private readonly repository: GoalsRepository,
  ) {}

  list(context: RequestContext, status?: GoalStatus) {
    return this.repository.list(context.actor.userId, status);
  }

  async get(context: RequestContext, id: string): Promise<GoalRecord> {
    return this.getOwned(context.actor.userId, id);
  }

  async getOwned(memberId: string, id: string): Promise<GoalRecord> {
    const goal = await this.repository.findOwned(memberId, id);
    if (!goal) throw notFound('goal');
    return goal;
  }

  findManyOwned(memberId: string, ids: string[]) {
    return this.repository.findManyOwned(memberId, ids);
  }

  async create(context: RequestContext, input: GoalInput): Promise<GoalRecord> {
    const [goal] = await this.repository.insertMany(this.db, [
      { ...input, memberId: context.actor.userId, conversationId: null, source: 'member' },
    ]);
    return goal!;
  }

  /** Persists goals accepted from an assistant proposal inside the caller's transaction. */
  createFromPlan(executor: Executor, memberId: string, conversationId: string, goals: GoalInput[]) {
    return this.repository.insertMany(
      executor,
      goals.map((goal) => ({ ...goal, memberId, conversationId, source: 'assistant' as const })),
    );
  }

  async update(context: RequestContext, id: string, update: GoalUpdate): Promise<GoalRecord> {
    const current = await this.getOwned(context.actor.userId, id);
    const patch: GoalPatch = { ...update };
    if (update.status && update.status !== current.status) {
      patch.completedAt = update.status === 'completed' ? new Date() : null;
    }
    const goal = await this.repository.update(context.actor.userId, id, patch);
    if (!goal) throw notFound('goal');
    return goal;
  }
}
