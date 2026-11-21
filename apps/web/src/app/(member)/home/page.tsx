'use client';

import {
  ArrowRight,
  BellRing,
  CalendarClock,
  LayoutGrid,
  LifeBuoy,
  MessagesSquare,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { AskBar } from '@/components/layout/ask-bar';
import { GoalPin } from '@/components/member/goal-pin';
import { SuggestionChips } from '@/components/member/suggestion-chips';
import { Badge, EmptyState, Skeleton } from '@/components/ui/feedback';
import {
  firstName,
  formatDateTime,
  formatDue,
  formatRelative,
  greeting,
  humanize,
  isOverdue,
} from '@/lib/format';
import {
  useConversations,
  useGoals,
  useHelpRequests,
  useMe,
  useReminders,
  useTasks,
} from '@/lib/queries';
import { groupTasksByGoal } from '@/lib/grouping';

export default function HomePage() {
  const { data: me } = useMe();
  const goals = useGoals();
  const tasks = useTasks();
  const reminders = useReminders();
  const conversations = useConversations();
  const help = useHelpRequests();

  const tasksByGoal = useMemo(() => groupTasksByGoal(tasks.data), [tasks.data]);

  const activeGoals = (goals.data ?? []).filter((goal) => goal.status === 'active');
  const upcoming = (tasks.data ?? [])
    .filter((task) => task.due_at && task.status !== 'completed' && task.status !== 'cancelled')
    .slice(0, 4);
  const scheduled = (reminders.data ?? [])
    .filter((reminder) => reminder.status === 'scheduled')
    .slice(0, 3);
  const openHelp = (help.data ?? []).filter(
    (item) => !['resolved', 'cancelled'].includes(item.status),
  );

  return (
    <div className="space-y-12">
      <section className="mx-auto max-w-3xl pt-2 text-center sm:pt-6">
        <h1 className="font-display text-[clamp(2.2rem,5vw,3.6rem)] font-semibold leading-tight tracking-tight">
          {greeting()}, {me ? firstName(me.user.display_name) : ''}
        </h1>
        <p className="mt-3 text-lg text-ink-soft">
          What would you like to get done? Say it in your own words.
        </p>
        <div className="mt-7">
          <AskBar size="lg" />
        </div>
        <div className="mt-5 flex justify-center">
          <SuggestionChips />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-10 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-labelledby="board-heading">
          <div className="mb-5 flex items-end justify-between gap-4">
            <div>
              <h2 id="board-heading" className="font-display text-3xl font-semibold">
                Your board
              </h2>
              <p className="text-ink-soft">Each card is a goal, with the next few steps.</p>
            </div>
            <Link
              href="/plans"
              className="hidden items-center gap-1.5 font-semibold hover:underline sm:inline-flex"
            >
              All plans <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {goals.isLoading ? (
            <div className="masonry columns-1 sm:columns-2 lg:columns-3 xl:columns-2 2xl:columns-3">
              {[0, 1, 2].map((index) => (
                <Skeleton key={index} className={index === 1 ? 'h-80' : 'h-64'} />
              ))}
            </div>
          ) : activeGoals.length === 0 ? (
            <EmptyState icon={<LayoutGrid className="h-6 w-6" />} title="Your board is empty">
              Ask for help with something above, and the plan you agree on will appear here as a
              card.
            </EmptyState>
          ) : (
            <div className="masonry columns-1 sm:columns-2 lg:columns-3 xl:columns-2 2xl:columns-3">
              {activeGoals.map((goal) => (
                <GoalPin key={goal.id} goal={goal} tasks={tasksByGoal.get(goal.id) ?? []} />
              ))}
            </div>
          )}
        </section>

        <aside className="space-y-5">
          <SideCard
            title="Coming up"
            icon={<CalendarClock className="h-5 w-5" />}
            href="/tasks"
            linkLabel="All tasks"
          >
            {upcoming.length === 0 && scheduled.length === 0 ? (
              <p className="text-ink-soft">
                Nothing with a date yet. Add a due date or a reminder to a task.
              </p>
            ) : (
              <ul className="space-y-3">
                {upcoming.map((task) => (
                  <li key={task.id} className="flex items-start justify-between gap-3">
                    <span className="font-medium leading-snug">{task.title}</span>
                    <Badge
                      tone={isOverdue(task.due_at) ? 'danger' : 'neutral'}
                      className="shrink-0"
                    >
                      {formatDue(task.due_at)?.replace('Due ', '')}
                    </Badge>
                  </li>
                ))}
                {scheduled.map((reminder) => (
                  <li
                    key={reminder.id}
                    className="flex items-start gap-2.5 text-[0.95rem] text-ink-soft"
                  >
                    <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden />
                    <span>
                      Reminder for{' '}
                      <span className="font-medium text-ink">{reminder.task_title}</span>,{' '}
                      {formatDateTime(reminder.scheduled_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </SideCard>

          <SideCard
            title="Help from a person"
            icon={<LifeBuoy className="h-5 w-5" />}
            href="/help"
            linkLabel="Help"
          >
            {openHelp.length === 0 ? (
              <p className="text-ink-soft">
                Our concierge team is here when you need someone. Just ask.
              </p>
            ) : (
              <ul className="space-y-3">
                {openHelp.slice(0, 3).map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`/help/${item.id}`}
                      className="block rounded-2xl bg-sunken p-3 hover:bg-sunken-strong"
                    >
                      <Badge tone={item.status === 'open' ? 'warning' : 'info'}>
                        {humanize(item.status)}
                      </Badge>
                      <p className="mt-2 line-clamp-2 text-[0.95rem] font-medium">{item.title}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SideCard>

          <SideCard
            title="Conversations"
            icon={<MessagesSquare className="h-5 w-5" />}
            href="/chat"
            linkLabel="All"
          >
            {(conversations.data ?? []).length === 0 ? (
              <p className="text-ink-soft">Your conversations with AggiFlow will show here.</p>
            ) : (
              <ul className="-mx-2 space-y-1">
                {(conversations.data ?? []).slice(0, 4).map((conversation) => (
                  <li key={conversation.id}>
                    <Link
                      href={`/chat/${conversation.id}`}
                      className="block rounded-2xl px-2 py-2 hover:bg-sunken"
                    >
                      <p className="truncate font-medium">{conversation.title}</p>
                      <p className="text-sm text-ink-faint">
                        {formatRelative(conversation.updated_at)}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SideCard>
        </aside>
      </div>
    </div>
  );
}

function SideCard({
  title,
  icon,
  href,
  linkLabel,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  href: string;
  linkLabel: string;
  children: React.ReactNode;
}) {
  return (
    <section className="pin p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold">
          {icon}
          {title}
        </h2>
        <Link
          href={href}
          className="text-sm font-semibold text-ink-soft hover:text-ink hover:underline"
        >
          {linkLabel}
        </Link>
      </div>
      {children}
    </section>
  );
}
