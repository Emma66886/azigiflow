import { Circle, CircleCheck, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { Badge, ProgressBar } from '@/components/ui/feedback';
import { cn } from '@/lib/cn';
import type { Goal, Task } from '@/lib/types';
import { CategoryCover } from './category-cover';

export function GoalPin({
  goal,
  tasks = [],
  className,
}: {
  goal: Goal;
  tasks?: Task[];
  className?: string;
}) {
  const upcoming = tasks.filter((task) => task.status !== 'cancelled').slice(0, 3);
  const { completed, total } = goal.progress;

  return (
    <Link
      href={`/plans/${goal.id}`}
      className={cn('pin pin-hover group block animate-rise overflow-hidden', className)}
      aria-label={`${goal.title}, ${completed} of ${total} tasks done`}
    >
      <CategoryCover category={goal.category} seed={goal.id} />
      <div className="space-y-4 p-5">
        <div>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {goal.status === 'completed' && <Badge tone="success">Completed</Badge>}
            {goal.source === 'assistant' && (
              <Badge tone="neutral">
                <Sparkles className="h-3 w-3" aria-hidden /> Suggested plan
              </Badge>
            )}
          </div>
          <h3 className="font-display text-[1.3rem] font-semibold leading-snug group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4">
            {goal.title}
          </h3>
          {goal.description && (
            <p className="mt-1.5 line-clamp-3 text-[0.95rem] text-ink-soft">{goal.description}</p>
          )}
        </div>

        {total > 0 && (
          <div className="space-y-1.5">
            <ProgressBar value={completed} total={total} />
            <p className="text-sm text-ink-soft">
              {completed} of {total} done
            </p>
          </div>
        )}

        {upcoming.length > 0 && (
          <ul className="space-y-2 border-t border-line pt-4">
            {upcoming.map((task) => (
              <li key={task.id} className="flex items-start gap-2.5 text-[0.93rem]">
                {task.status === 'completed' ? (
                  <CircleCheck
                    className="mt-0.5 h-4.5 w-4.5 shrink-0 text-success"
                    aria-label="Done"
                  />
                ) : (
                  <Circle
                    className="mt-0.5 h-4.5 w-4.5 shrink-0 text-ink-faint"
                    aria-label="To do"
                  />
                )}
                <span className={cn(task.status === 'completed' && 'text-ink-faint line-through')}>
                  {task.title}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Link>
  );
}
