'use client';

import { BellRing, CheckSquare, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CompleteTaskDialog, ReminderDialog } from '@/components/member/task-dialogs';
import { TaskItem } from '@/components/member/task-item';
import { IconButton } from '@/components/ui/button';
import { Badge, EmptyState, Skeleton } from '@/components/ui/feedback';
import { Pills } from '@/components/ui/pills';
import { formatDateTime, humanize } from '@/lib/format';
import { useCancelReminder, useGoals, useReminders, useTasks } from '@/lib/queries';
import type { Reminder, Task } from '@/lib/types';

type Filter = 'open' | 'in_progress' | 'completed';

const REMINDER_TONE: Record<
  Reminder['status'],
  'info' | 'success' | 'danger' | 'neutral' | 'warning'
> = {
  scheduled: 'info',
  sending: 'warning',
  sent: 'success',
  delivered: 'success',
  failed: 'danger',
  cancelled: 'neutral',
};

export default function TasksPage() {
  const tasks = useTasks();
  const goals = useGoals();
  const reminders = useReminders();
  const cancel = useCancelReminder();
  const [filter, setFilter] = useState<Filter>('open');
  const [completing, setCompleting] = useState<Task | null>(null);
  const [reminding, setReminding] = useState<Task | null>(null);

  const goalById = useMemo(
    () => new Map((goals.data ?? []).map((goal) => [goal.id, goal])),
    [goals.data],
  );
  const all = tasks.data ?? [];
  const groups: Record<Filter, Task[]> = {
    open: all.filter((task) => task.status === 'todo' || task.status === 'in_progress'),
    in_progress: all.filter((task) => task.status === 'in_progress'),
    completed: all.filter((task) => task.status === 'completed'),
  };
  const visible = groups[filter];
  const activeReminders = (reminders.data ?? [])
    .filter((reminder) => reminder.status !== 'cancelled')
    .slice(0, 12);

  return (
    <div className="grid grid-cols-1 gap-10 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <section className="space-y-6">
        <div>
          <h1 className="font-display text-4xl font-semibold">Tasks</h1>
          <p className="mt-1 text-ink-soft">
            Tick things off as you go. Set a reminder for anything you might forget.
          </p>
        </div>
        <Pills
          label="Filter tasks"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'open', label: 'To do', count: groups.open.length },
            { value: 'in_progress', label: 'In progress', count: groups.in_progress.length },
            { value: 'completed', label: 'Done', count: groups.completed.length },
          ]}
        />
        {tasks.isLoading ? (
          <div className="space-y-3">
            {[0, 1, 2, 3].map((index) => (
              <Skeleton key={index} className="h-24" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <EmptyState
            icon={<CheckSquare className="h-6 w-6" />}
            title={filter === 'completed' ? 'Nothing done yet' : 'All clear'}
          >
            {filter === 'completed'
              ? 'Completed tasks will collect here.'
              : 'New steps from your plans will show up here.'}
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {visible.map((task) => (
              <TaskItem
                key={task.id}
                task={task}
                goal={goalById.get(task.goal_id)}
                reminders={(reminders.data ?? []).filter(
                  (reminder) => reminder.task_id === task.id,
                )}
                onComplete={setCompleting}
                onRemind={setReminding}
              />
            ))}
          </ul>
        )}
      </section>

      <aside className="space-y-4 xl:sticky xl:top-24 xl:self-start">
        <h2 className="flex items-center gap-2 font-display text-2xl font-semibold">
          <BellRing className="h-5 w-5" /> Reminders
        </h2>
        {activeReminders.length === 0 ? (
          <p className="text-ink-soft">
            Reminders you set will show here, with whether they were delivered.
          </p>
        ) : (
          <ul className="space-y-2">
            {activeReminders.map((reminder) => (
              <li key={reminder.id} className="pin flex items-start gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold leading-snug">{reminder.task_title ?? 'Task'}</p>
                  <p className="mt-0.5 text-sm text-ink-soft">
                    {reminder.kind === 'follow_up' ? 'Check-in' : 'Reminder'} by{' '}
                    {reminder.channel === 'sms' ? 'text' : 'email'},{' '}
                    {formatDateTime(reminder.scheduled_at)}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Badge
                      tone={
                        reminder.status === 'scheduled' && reminder.attempts > 0
                          ? 'warning'
                          : REMINDER_TONE[reminder.status]
                      }
                    >
                      {reminder.status === 'scheduled' && reminder.attempts > 0
                        ? 'Retrying'
                        : humanize(reminder.status)}
                    </Badge>
                    {reminder.attempts > 1 && (
                      <Badge tone="neutral">{reminder.attempts} attempts</Badge>
                    )}
                  </div>
                  {reminder.last_error && reminder.status !== 'sent' && (
                    <p className="mt-2 text-xs text-ink-faint">
                      Last attempt: {reminder.last_error}
                    </p>
                  )}
                </div>
                {reminder.status === 'scheduled' && (
                  <IconButton label="Cancel reminder" onClick={() => cancel.mutate(reminder.id)}>
                    <X className="h-4 w-4" />
                  </IconButton>
                )}
              </li>
            ))}
          </ul>
        )}
      </aside>

      <CompleteTaskDialog task={completing} onClose={() => setCompleting(null)} />
      <ReminderDialog task={reminding} onClose={() => setReminding(null)} />
    </div>
  );
}
