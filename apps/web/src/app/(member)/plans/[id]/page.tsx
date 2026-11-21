'use client';

import {
  ArrowLeft,
  Archive,
  CheckCircle2,
  MessagesSquare,
  Plus,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { CategoryCover } from '@/components/member/category-cover';
import { ResourcePin } from '@/components/member/resource-pin';
import { CompleteTaskDialog, ReminderDialog } from '@/components/member/task-dialogs';
import { TaskItem } from '@/components/member/task-item';
import { Button, ButtonLink } from '@/components/ui/button';
import { Badge, Notice, ProgressBar, Skeleton } from '@/components/ui/feedback';
import { Input, Select } from '@/components/ui/field';
import { ApiError } from '@/lib/api';
import { categoryOf } from '@/lib/categories';
import {
  useCreateTask,
  useGoal,
  useGoalResources,
  useReminders,
  useTasks,
  useUpdateGoal,
} from '@/lib/queries';
import type { Task, TaskPriority } from '@/lib/types';

export default function GoalPage() {
  const { id } = useParams<{ id: string }>();
  const goal = useGoal(id);
  const tasks = useTasks({ goal_id: id });
  const reminders = useReminders();
  const resources = useGoalResources(id);
  const updateGoal = useUpdateGoal(id);
  const [completing, setCompleting] = useState<Task | null>(null);
  const [reminding, setReminding] = useState<Task | null>(null);

  if (goal.isLoading) return <Skeleton className="h-96" />;
  if (goal.error) {
    return (
      <Notice tone="danger" title="We could not open this goal">
        {goal.error instanceof ApiError ? goal.error.message : 'Please try again.'}
      </Notice>
    );
  }
  const data = goal.data!;
  const style = categoryOf(data.category);
  const open = (tasks.data ?? []).filter(
    (task) => task.status !== 'completed' && task.status !== 'cancelled',
  );
  const done = (tasks.data ?? []).filter((task) => task.status === 'completed');

  return (
    <div className="space-y-8">
      <Link
        href="/plans"
        className="inline-flex items-center gap-1.5 font-semibold text-ink-soft hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" /> Plans
      </Link>

      <section className="pin overflow-hidden">
        <div className="grid grid-cols-1 md:grid-cols-[18rem_minmax(0,1fr)]">
          <CategoryCover category={data.category} seed={data.id} height="h-48 md:h-full" />
          <div className="space-y-4 p-6 sm:p-8">
            <div className="flex flex-wrap gap-2">
              <Badge tone="neutral">{style.label}</Badge>
              {data.status !== 'active' && (
                <Badge tone={data.status === 'completed' ? 'success' : 'neutral'}>
                  {data.status}
                </Badge>
              )}
              {data.source === 'assistant' && (
                <Badge tone="neutral">
                  <Sparkles className="h-3 w-3" aria-hidden /> Suggested by AggiFlow
                </Badge>
              )}
            </div>
            <h1 className="font-display text-4xl font-semibold leading-tight">{data.title}</h1>
            {data.description && (
              <p className="max-w-2xl text-lg text-ink-soft">{data.description}</p>
            )}
            {data.progress.total > 0 && (
              <div className="max-w-md space-y-1.5">
                <ProgressBar value={data.progress.completed} total={data.progress.total} />
                <p className="text-sm text-ink-soft">
                  {data.progress.completed} of {data.progress.total} steps done
                </p>
              </div>
            )}
            <div className="flex flex-wrap gap-2 pt-2">
              {data.status === 'active' ? (
                <>
                  <Button
                    variant="secondary"
                    icon={<CheckCircle2 className="h-4 w-4" />}
                    onClick={() => updateGoal.mutate({ status: 'completed' })}
                  >
                    Mark goal complete
                  </Button>
                  <Button
                    variant="ghost"
                    icon={<Archive className="h-4 w-4" />}
                    onClick={() => updateGoal.mutate({ status: 'archived' })}
                  >
                    Archive
                  </Button>
                </>
              ) : (
                <Button
                  variant="secondary"
                  icon={<RotateCcw className="h-4 w-4" />}
                  onClick={() => updateGoal.mutate({ status: 'active' })}
                >
                  Make active again
                </Button>
              )}
              {data.conversation_id && (
                <ButtonLink
                  href={`/chat/${data.conversation_id}`}
                  variant="ghost"
                  icon={<MessagesSquare className="h-4 w-4" />}
                >
                  Open the conversation
                </ButtonLink>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="space-y-4">
          <h2 className="font-display text-2xl font-semibold">Steps</h2>
          <AddTaskForm goalId={id} />
          <ul className="space-y-3">
            {open.map((task) => (
              <TaskItem
                key={task.id}
                task={task}
                reminders={(reminders.data ?? []).filter(
                  (reminder) => reminder.task_id === task.id,
                )}
                onComplete={setCompleting}
                onRemind={setReminding}
              />
            ))}
          </ul>
          {done.length > 0 && (
            <details className="group rounded-[var(--radius-pin)] bg-surface/60 p-4">
              <summary className="cursor-pointer font-semibold">Done ({done.length})</summary>
              <ul className="mt-3 space-y-3">
                {done.map((task) => (
                  <TaskItem
                    key={task.id}
                    task={task}
                    onComplete={setCompleting}
                    onRemind={setReminding}
                  />
                ))}
              </ul>
            </details>
          )}
        </section>

        <aside className="space-y-4">
          <h2 className="font-display text-2xl font-semibold">Places that may help</h2>
          {(resources.data?.data ?? []).map((resource) => (
            <ResourcePin key={resource.id} resource={resource} compact />
          ))}
          {resources.data && <p className="text-xs text-ink-faint">{resources.data.disclaimer}</p>}
        </aside>
      </div>

      <CompleteTaskDialog task={completing} onClose={() => setCompleting(null)} />
      <ReminderDialog task={reminding} onClose={() => setReminding(null)} />
    </div>
  );
}

function AddTaskForm({ goalId }: { goalId: string }) {
  const create = useCreateTask();
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (title.trim().length < 3) return;
    await create.mutateAsync({ goal_id: goalId, title: title.trim(), priority, due_at: null });
    setTitle('');
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
      <label htmlFor="new-step" className="sr-only">
        New step
      </label>
      <Input
        id="new-step"
        placeholder="Add a step, for example: call the clinic"
        value={title}
        maxLength={140}
        onChange={(e) => setTitle(e.target.value)}
      />
      <label htmlFor="new-step-priority" className="sr-only">
        Priority
      </label>
      <Select
        id="new-step-priority"
        value={priority}
        onChange={(e) => setPriority(e.target.value as TaskPriority)}
        className="sm:w-40"
      >
        <option value="high">High</option>
        <option value="medium">Medium</option>
        <option value="low">Low</option>
      </Select>
      <Button
        type="submit"
        icon={<Plus className="h-4 w-4" />}
        loading={create.isPending}
        disabled={title.trim().length < 3}
      >
        Add
      </Button>
    </form>
  );
}
