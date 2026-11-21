import type { Database, Executor } from '../../infrastructure/database/client.js';
import type { Outbox } from '../../infrastructure/queue/outbox.js';
import type { RequestContext } from '../../shared/context.js';
import type { NotificationChannel, TaskPriority, TaskStatus } from '../../shared/domain.js';
import { conflict, notFound, unprocessable } from '../../shared/errors/app-error.js';
import type { AuditLog } from '../audit/index.js';
import type { GoalProgress, GoalsService } from '../goals/index.js';
import type { ProfilesService } from '../profiles/index.js';
import { assertTransition } from './task-state.js';
import type { TaskFilters, TaskPatch, TaskRecord, TasksRepository } from './tasks.repository.js';

export interface TaskInput {
  goalId: string;
  title: string;
  description: string;
  priority: TaskPriority;
  dueAt: Date | null;
}

export interface TaskUpdate {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  dueAt?: Date | null;
  status?: TaskStatus;
}

export interface FollowUpInput {
  channel: NotificationChannel;
  scheduledAt: Date;
  note: string | null;
}

const LIST_LIMIT = 200;
const MAX_FOLLOW_UP_DAYS = 365;

export class TasksService {
  constructor(
    private readonly db: Database,
    private readonly repository: TasksRepository,
    private readonly goals: GoalsService,
    private readonly profiles: ProfilesService,
    private readonly outbox: Outbox,
    private readonly audit: AuditLog,
  ) {}

  list(context: RequestContext, filters: TaskFilters) {
    return this.repository.list(context.actor.userId, filters, LIST_LIMIT);
  }

  get(context: RequestContext, id: string) {
    return this.getOwned(context.actor.userId, id);
  }

  async getOwned(memberId: string, id: string): Promise<TaskRecord> {
    const task = await this.repository.findOwned(memberId, id);
    if (!task) throw notFound('task');
    return task;
  }

  findById(id: string) {
    return this.repository.findById(id);
  }

  findManyOwned(memberId: string, ids: string[]) {
    return this.repository.findManyOwned(memberId, ids);
  }

  async create(context: RequestContext, input: TaskInput): Promise<TaskRecord> {
    const memberId = context.actor.userId;
    await this.goals.getOwned(memberId, input.goalId);
    const [task] = await this.repository.insertMany(this.db, [
      { ...input, memberId, source: 'member' },
    ]);
    return task!;
  }

  /** Persists tasks accepted from an assistant proposal inside the caller's transaction. */
  createFromPlan(executor: Executor, memberId: string, tasks: TaskInput[]) {
    return this.repository.insertMany(
      executor,
      tasks.map((task) => ({ ...task, memberId, source: 'assistant' as const })),
    );
  }

  async update(context: RequestContext, id: string, update: TaskUpdate): Promise<TaskRecord> {
    const memberId = context.actor.userId;
    const current = await this.getOwned(memberId, id);
    const statusChange = update.status !== undefined && update.status !== current.status;
    if (statusChange) assertTransition(current.status, update.status!);

    const patch: TaskPatch = {
      title: update.title,
      description: update.description,
      priority: update.priority,
      dueAt: update.dueAt,
      status: update.status,
    };
    if (statusChange) patch.completedAt = update.status === 'completed' ? new Date() : null;

    return this.db.transaction(async (tx) => {
      const task = await this.repository.update(tx, memberId, id, prune(patch), current.status);
      if (!task)
        throw conflict('task_changed', 'This task was just changed. Refresh and try again.');

      if (statusChange) {
        await this.audit.record(tx, context, {
          action: 'task.status_changed',
          resourceType: 'task',
          resourceId: task.id,
          metadata: { from: current.status, to: task.status },
        });
        if (task.status === 'completed') await this.enqueueCompletion(tx, context, task, null);
      }
      return task;
    });
  }

  async complete(
    context: RequestContext,
    id: string,
    followUp: FollowUpInput | null,
  ): Promise<TaskRecord> {
    const memberId = context.actor.userId;
    const current = await this.getOwned(memberId, id);
    assertTransition(current.status, 'completed');

    if (followUp) {
      const now = Date.now();
      const at = followUp.scheduledAt.getTime();
      if (at <= now || at > now + MAX_FOLLOW_UP_DAYS * 24 * 60 * 60 * 1000) {
        throw unprocessable('Choose a follow-up time in the next 12 months.', [
          { field: 'follow_up.scheduled_at', message: 'Must be in the future and within a year' },
        ]);
      }
      await this.profiles.assertChannelAllowed(memberId, followUp.channel);
    }

    return this.db.transaction(async (tx) => {
      const task = await this.repository.update(
        tx,
        memberId,
        id,
        { status: 'completed', completedAt: new Date() },
        current.status,
      );
      if (!task)
        throw conflict('task_changed', 'This task was just changed. Refresh and try again.');

      await this.audit.record(tx, context, {
        action: 'task.completed',
        resourceType: 'task',
        resourceId: task.id,
        metadata: { from: current.status, follow_up: followUp !== null },
      });
      await this.enqueueCompletion(tx, context, task, followUp);
      return task;
    });
  }

  async progressByGoal(memberId: string, goalIds: string[]): Promise<Map<string, GoalProgress>> {
    const rows = await this.repository.progressByGoal(memberId, goalIds);
    return new Map(rows.map((row) => [row.goalId, { total: row.total, completed: row.completed }]));
  }

  private enqueueCompletion(
    executor: Executor,
    context: RequestContext,
    task: TaskRecord,
    followUp: FollowUpInput | null,
  ) {
    return this.outbox.enqueue(executor, {
      type: 'task.completed',
      payload: {
        taskId: task.id,
        memberId: task.memberId,
        followUp: followUp
          ? {
              channel: followUp.channel,
              scheduled_at: followUp.scheduledAt.toISOString(),
              note: followUp.note,
            }
          : null,
      },
      idempotencyKey: `task.completed:${task.id}:${task.completedAt!.getTime()}`,
      correlationId: context.correlationId,
    });
  }
}

function prune<T extends object>(patch: T): T {
  return Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as T;
}
