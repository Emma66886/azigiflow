'use client';

import { Inbox } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  PRIORITY_BAR,
  PRIORITY_TONE,
  REASON_LABEL,
  STATUS_TONE,
} from '@/components/staff/case-labels';
import { Badge, EmptyState, Skeleton } from '@/components/ui/feedback';
import { Pills } from '@/components/ui/pills';
import { cn } from '@/lib/cn';
import { formatRelative, humanize } from '@/lib/format';
import { useMe, useStaffCases } from '@/lib/queries';

type View = 'queue' | 'mine' | 'all';

export default function CaseQueuePage() {
  const { data: me } = useMe();
  const [view, setView] = useState<View>('queue');
  const queue = useStaffCases('queue');
  const mine = useStaffCases('mine');
  const active = useStaffCases(view);
  const isAdmin = me?.user.role === 'admin';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-4xl font-semibold">Cases</h1>
        <p className="mt-1 text-ink-soft">
          Urgent cases sort to the top. Claim a case to see the conversation and contact the member.
        </p>
      </div>

      <Pills
        label="Case view"
        value={view}
        onChange={setView}
        options={[
          { value: 'queue', label: 'Unclaimed', count: queue.data?.length },
          { value: 'mine', label: 'Assigned to me', count: mine.data?.length },
          ...(isAdmin ? [{ value: 'all' as const, label: 'All cases' }] : []),
        ]}
      />

      {active.isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
      ) : (active.data ?? []).length === 0 ? (
        <EmptyState
          icon={<Inbox className="h-6 w-6" />}
          title={view === 'queue' ? 'The queue is clear' : 'No cases here'}
        >
          {view === 'queue'
            ? 'New requests from members will appear here as they arrive.'
            : 'Claim a case from the queue to start.'}
        </EmptyState>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {active.data!.map((item) => (
            <li key={item.id}>
              <Link
                href={`/concierge/cases/${item.id}`}
                className="pin pin-hover relative flex overflow-hidden"
              >
                <span className={cn('w-1.5 shrink-0', PRIORITY_BAR[item.priority])} aria-hidden />
                <div className="min-w-0 flex-1 space-y-2.5 p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={PRIORITY_TONE[item.priority]}>{humanize(item.priority)}</Badge>
                    <Badge tone="neutral">{REASON_LABEL[item.reason]}</Badge>
                    {view !== 'queue' && (
                      <Badge tone={STATUS_TONE[item.status]}>{humanize(item.status)}</Badge>
                    )}
                    <span className="ml-auto text-sm text-ink-faint">
                      {formatRelative(item.created_at)}
                    </span>
                  </div>
                  <p className="font-semibold">{item.member_name}</p>
                  <p className="line-clamp-2 text-[0.95rem] text-ink-soft">{item.summary}</p>
                  {item.assignee && view === 'all' && (
                    <p className="text-sm text-ink-faint">
                      Assigned to {item.assignee.display_name}
                    </p>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
