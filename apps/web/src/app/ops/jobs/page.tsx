'use client';

import { RotateCcw } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Notice, Skeleton, type Tone } from '@/components/ui/feedback';
import { Pills } from '@/components/ui/pills';
import { ApiError } from '@/lib/api';
import { formatDateTime, humanize } from '@/lib/format';
import { useOutbox, useRetryOutbox } from '@/lib/queries';
import type { OutboxEvent } from '@/lib/types';

type Filter = 'all' | OutboxEvent['status'];

const STATUS_TONE: Record<OutboxEvent['status'], Tone> = {
  pending: 'neutral',
  dispatched: 'info',
  retrying: 'warning',
  completed: 'success',
  dead_lettered: 'danger',
};

function JobsView() {
  const params = useSearchParams();
  const router = useRouter();
  const filter = (params.get('status') as Filter | null) ?? 'all';
  const jobs = useOutbox(filter === 'all' ? undefined : filter);
  const retry = useRetryOutbox();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-4xl font-semibold">Background jobs</h1>
        <p className="mt-1 text-ink-soft">
          Every job is written to the outbox in the same transaction as the change that caused it,
          then published to the queue. Exhausted jobs stop here for a person to retry.
        </p>
      </div>

      <Pills
        label="Job status"
        value={filter}
        onChange={(value) =>
          router.replace(value === 'all' ? '/ops/jobs' : `/ops/jobs?status=${value}`)
        }
        options={[
          { value: 'all', label: 'All' },
          { value: 'pending', label: 'Pending' },
          { value: 'retrying', label: 'Retrying' },
          { value: 'dead_lettered', label: 'Dead-lettered' },
          { value: 'completed', label: 'Completed' },
        ]}
      />

      {retry.error instanceof ApiError && <Notice tone="danger">{retry.error.message}</Notice>}

      {jobs.isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="overflow-x-auto rounded-[1.25rem] bg-surface shadow-[var(--shadow-pin)]">
          <table className="w-full min-w-[760px] text-left text-sm">
            <caption className="sr-only">Background jobs</caption>
            <thead className="border-b border-line text-ink-faint">
              <tr>
                <th className="px-5 py-3 font-semibold">Job</th>
                <th className="px-3 py-3 font-semibold">Status</th>
                <th className="px-3 py-3 text-right font-semibold">Attempts</th>
                <th className="px-3 py-3 font-semibold">Due</th>
                <th className="px-3 py-3 font-semibold">Last error</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(jobs.data ?? []).map((job) => (
                <tr key={job.id} className="align-top">
                  <td className="px-5 py-3.5">
                    <p className="font-semibold">{job.event_type}</p>
                    <p className="font-mono text-xs text-ink-faint">{job.id.slice(0, 8)}</p>
                  </td>
                  <td className="px-3 py-3.5">
                    <Badge tone={STATUS_TONE[job.status]}>{humanize(job.status)}</Badge>
                  </td>
                  <td className="px-3 py-3.5 text-right tabular-nums">
                    {job.attempts} / {job.max_attempts}
                  </td>
                  <td className="px-3 py-3.5 whitespace-nowrap">
                    {formatDateTime(job.available_at)}
                  </td>
                  <td className="max-w-xs px-3 py-3.5 text-ink-soft">{job.last_error ?? ''}</td>
                  <td className="px-5 py-3.5 text-right">
                    {job.status === 'dead_lettered' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<RotateCcw className="h-3.5 w-3.5" />}
                        onClick={() => retry.mutate(job.id)}
                      >
                        Retry
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {(jobs.data ?? []).length === 0 && (
            <p className="p-6 text-center text-ink-soft">No jobs with this status.</p>
          )}
        </div>
      )}
    </div>
  );
}

export default function JobsPage() {
  return (
    <Suspense>
      <JobsView />
    </Suspense>
  );
}
