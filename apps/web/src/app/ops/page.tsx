'use client';

import { AlertOctagon, Bot, Clock, Coins, Gauge, Inbox, MailCheck, ShieldX } from 'lucide-react';
import Link from 'next/link';
import { FaultPanel } from '@/components/staff/fault-panel';
import { formatCount, MeterList, StatTile } from '@/components/staff/metrics';
import { REASON_LABEL } from '@/components/staff/case-labels';
import { Notice, Skeleton } from '@/components/ui/feedback';
import { formatTime, humanize, percent } from '@/lib/format';
import { useOverview } from '@/lib/queries';
import type { CaseReason } from '@/lib/types';

const ms = (value: number | null) =>
  value === null ? 'n/a' : value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${value} ms`;

const toRows = (record: Record<string, number>, label: (key: string) => string = humanize) =>
  Object.entries(record).map(([key, value]) => ({ label: label(key), value }));

export default function OverviewPage() {
  const overview = useOverview();

  if (overview.isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-32" />
        ))}
      </div>
    );
  }
  if (!overview.data) return <Notice tone="danger">The overview could not be loaded.</Notice>;
  const data = overview.data;
  const model = data.llm.models[0];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-semibold">Operations</h1>
          <p className="mt-1 text-ink-soft">
            Last {data.window_hours} hours. Refreshes every few seconds; updated{' '}
            {formatTime(data.generated_at)}.
          </p>
        </div>
        {model && (
          <p className="rounded-full bg-sunken px-4 py-2 text-sm font-semibold text-ink-soft">
            Model: {model.provider} / {model.model}
          </p>
        )}
      </div>

      <section aria-label="Headline metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          icon={<Bot className="h-4 w-4" />}
          label="Assistant turns"
          value={formatCount(data.llm.runs)}
          detail={`${percent(data.llm.failure_rate)} failed, ${data.llm.retried_runs} needed a retry`}
          tone={data.llm.failure_rate > 0.1 ? 'warning' : 'default'}
        />
        <StatTile
          icon={<Clock className="h-4 w-4" />}
          label="Model latency p95"
          value={ms(data.llm.p95_latency_ms)}
          detail={`p50 ${ms(data.llm.p50_latency_ms)}, first token ${ms(data.llm.p50_first_token_ms)}`}
        />
        <StatTile
          icon={<Coins className="h-4 w-4" />}
          label="Estimated model spend"
          value={`$${data.llm.estimated_cost_usd.toFixed(2)}`}
          detail={`${formatCount(data.llm.input_tokens)} in, ${formatCount(data.llm.output_tokens)} out tokens`}
        />
        <StatTile
          icon={<ShieldX className="h-4 w-4" />}
          label="Plans rejected by policy"
          value={percent(data.proposals.rejection_rate)}
          detail="Of proposals that reached validation"
        />
        <StatTile
          icon={<Inbox className="h-4 w-4" />}
          label="Open concierge cases"
          value={formatCount(data.escalations.active)}
          detail={`${data.escalations.unassigned} waiting to be claimed`}
          tone={data.escalations.unassigned > 0 ? 'warning' : 'default'}
        />
        <StatTile
          icon={<Clock className="h-4 w-4" />}
          label="Median first response"
          value={
            data.escalations.median_first_response_minutes === null
              ? 'n/a'
              : `${data.escalations.median_first_response_minutes} min`
          }
          detail="From case opened to first concierge reply"
        />
        <StatTile
          icon={<MailCheck className="h-4 w-4" />}
          label="Reminder delivery"
          value={percent(data.reminders.delivery_success_rate)}
          detail="Sent or delivered, of all attempted"
        />
        <StatTile
          icon={<AlertOctagon className="h-4 w-4" />}
          label="Dead-lettered jobs"
          value={formatCount(data.queue.dead_lettered)}
          detail={
            data.queue.dead_lettered > 0 ? (
              <Link
                href="/ops/jobs?status=dead_lettered"
                className="font-semibold text-danger underline"
              >
                Review and retry
              </Link>
            ) : (
              'Nothing needs attention'
            )
          }
          tone={data.queue.dead_lettered > 0 ? 'danger' : 'default'}
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <MeterList
          title="Escalations by reason"
          rows={toRows(
            data.escalations.by_reason,
            (key) => REASON_LABEL[key as CaseReason] ?? humanize(key),
          )}
        />
        <MeterList title="Plan validation outcomes" rows={toRows(data.proposals.outcomes)} />
        <MeterList title="Reminders by status" rows={toRows(data.reminders.by_status)} />
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <section className="rounded-[1.25rem] bg-surface p-5 shadow-[var(--shadow-pin)]">
          <h3 className="flex items-center gap-2 font-semibold">
            <Gauge className="h-4.5 w-4.5" aria-hidden /> Queue and API
          </h3>
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 text-sm sm:grid-cols-3">
            {Object.entries(data.queue.depth ?? { unavailable: 0 }).map(([state, value]) => (
              <div key={state}>
                <dt className="text-ink-faint">Queue {state}</dt>
                <dd className="text-xl font-semibold">
                  {data.queue.depth ? formatCount(value) : 'n/a'}
                </dd>
              </div>
            ))}
            {Object.entries(data.queue.outbox).map(([state, value]) => (
              <div key={state}>
                <dt className="text-ink-faint">Outbox {humanize(state).toLowerCase()}</dt>
                <dd className="text-xl font-semibold">{formatCount(value)}</dd>
              </div>
            ))}
            <div>
              <dt className="text-ink-faint">API p95, excluding model calls</dt>
              <dd className="text-xl font-semibold">{ms(data.http.p95_ms)}</dd>
            </div>
            <div>
              <dt className="text-ink-faint">API error rate</dt>
              <dd className="text-xl font-semibold">{percent(data.http.error_rate)}</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs text-ink-faint">
            Prometheus metrics are exposed at /metrics on the API and the worker for scraping.
          </p>
        </section>
        <FaultPanel />
      </div>
    </div>
  );
}
