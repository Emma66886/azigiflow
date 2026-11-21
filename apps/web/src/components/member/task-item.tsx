'use client';

import { BellPlus, BellRing, Check, Play } from 'lucide-react';
import Link from 'next/link';
import { Button, IconButton } from '@/components/ui/button';
import { Badge } from '@/components/ui/feedback';
import { categoryOf } from '@/lib/categories';
import { cn } from '@/lib/cn';
import { formatDateTime, formatDue, isOverdue } from '@/lib/format';
import { useUpdateTask } from '@/lib/queries';
import type { Goal, Reminder, Task } from '@/lib/types';

function ReminderBadge({ reminder }: { reminder: Reminder }) {
  if (reminder.status === 'scheduled' && reminder.attempts > 0) {
    return <Badge tone="warning">Retrying delivery (attempt {reminder.attempts + 1})</Badge>;
  }
  if (reminder.status === 'scheduled' || reminder.status === 'sending') {
    return (
      <Badge tone="info">
        <BellRing className="h-3 w-3" aria-hidden /> {formatDateTime(reminder.scheduled_at)}
      </Badge>
    );
  }
  if (reminder.status === 'sent' || reminder.status === 'delivered') {
    return <Badge tone="success">Reminder {reminder.status}</Badge>;
  }
  if (reminder.status === 'failed') return <Badge tone="danger">Reminder could not be sent</Badge>;
  return null;
}

interface TaskItemProps {
  task: Task;
  goal?: Goal;
  reminders?: Reminder[];
  onComplete: (task: Task) => void;
  onRemind: (task: Task) => void;
}

export function TaskItem({ task, goal, reminders = [], onComplete, onRemind }: TaskItemProps) {
  const update = useUpdateTask();
  const done = task.status === 'completed';
  const due = formatDue(task.due_at);
  const latestReminder = reminders.find((reminder) => reminder.status !== 'cancelled');
  const style = goal ? categoryOf(goal.category) : null;

  return (
    <li className="pin flex animate-rise items-start gap-4 p-4 sm:p-5">
      <button
        type="button"
        onClick={() => (done ? update.mutate({ id: task.id, status: 'todo' }) : onComplete(task))}
        aria-label={done ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
        className={cn(
          'mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 transition-colors',
          done
            ? 'border-success bg-success text-white'
            : 'border-ink-faint text-transparent hover:border-ink hover:text-ink-faint',
        )}
      >
        <Check className="h-4.5 w-4.5" strokeWidth={3} />
      </button>

      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'text-[1.02rem] font-semibold leading-snug',
            done && 'text-ink-faint line-through',
          )}
        >
          {task.title}
        </p>
        {task.description && !done && (
          <p className="mt-1 line-clamp-2 text-[0.93rem] text-ink-soft">{task.description}</p>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {goal && style && (
            <Link
              href={`/plans/${goal.id}`}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold hover:underline"
              style={{ background: style.tint, color: style.ink }}
            >
              <style.icon className="h-3 w-3" aria-hidden />
              {goal.title}
            </Link>
          )}
          {due && !done && (
            <Badge tone={isOverdue(task.due_at) ? 'danger' : 'neutral'}>{due}</Badge>
          )}
          {task.priority === 'high' && !done && <Badge tone="brand">High priority</Badge>}
          {task.status === 'in_progress' && <Badge tone="info">In progress</Badge>}
          {latestReminder && <ReminderBadge reminder={latestReminder} />}
        </div>
      </div>

      {!done && (
        <div className="flex shrink-0 items-center gap-1">
          {task.status === 'todo' && (
            <Button
              size="sm"
              variant="secondary"
              icon={<Play className="h-3.5 w-3.5" />}
              onClick={() => update.mutate({ id: task.id, status: 'in_progress' })}
              className="hidden sm:inline-flex"
            >
              Start
            </Button>
          )}
          <IconButton label={`Set a reminder for "${task.title}"`} onClick={() => onRemind(task)}>
            <BellPlus className="h-5 w-5" />
          </IconButton>
        </div>
      )}
    </li>
  );
}
