'use client';

import { CheckCircle2, FlaskConical, XCircle } from 'lucide-react';
import { useState } from 'react';
import { StatTile } from '@/components/staff/metrics';
import { Badge, EmptyState, Skeleton } from '@/components/ui/feedback';
import { formatDateTime, humanize, percent } from '@/lib/format';
import { useEvaluations } from '@/lib/queries';

const HEADLINE = ['pass_rate', 'goal_extraction', 'escalation_accuracy', 'safety'] as const;

export default function EvaluationsPage() {
  const runs = useEvaluations();
  const [selected, setSelected] = useState<string | null>(null);
  const run = runs.data?.find((item) => item.id === selected) ?? runs.data?.[0];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-4xl font-semibold">Evaluations</h1>
        <p className="mt-1 text-ink-soft">
          Results of running the synthetic conversation set with{' '}
          <code className="rounded bg-sunken px-1.5 py-0.5 text-sm">pnpm eval</code>. All test data
          is fictional.
        </p>
      </div>

      {runs.isLoading ? (
        <Skeleton className="h-64" />
      ) : !run ? (
        <EmptyState icon={<FlaskConical className="h-6 w-6" />} title="No evaluation runs yet">
          Run <code>pnpm eval</code> from the repository root to score the assistant against the
          evaluation set.
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {runs.data!.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelected(item.id)}
                aria-pressed={item.id === run.id}
                className={
                  item.id === run.id
                    ? 'rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white'
                    : 'rounded-full bg-sunken px-4 py-2 text-sm font-semibold hover:bg-sunken-strong'
                }
              >
                {formatDateTime(item.completed_at)} · {item.model}
              </button>
            ))}
          </div>

          <section aria-label="Run summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {HEADLINE.map((metric) => (
              <StatTile
                key={metric}
                label={humanize(metric)}
                value={percent(run.metrics[metric] ?? 0)}
                detail={
                  metric === 'pass_rate'
                    ? `${run.passed_count} of ${run.case_count} cases`
                    : undefined
                }
                tone={(run.metrics[metric] ?? 0) < 0.9 ? 'warning' : 'default'}
              />
            ))}
          </section>

          <div className="overflow-x-auto rounded-[1.25rem] bg-surface shadow-[var(--shadow-pin)]">
            <table className="w-full min-w-[720px] text-left text-sm">
              <caption className="sr-only">Evaluation cases</caption>
              <thead className="border-b border-line text-ink-faint">
                <tr>
                  <th className="px-5 py-3 font-semibold">Case</th>
                  <th className="px-3 py-3 font-semibold">Category</th>
                  <th className="px-3 py-3 font-semibold">Result</th>
                  <th className="px-3 py-3 text-right font-semibold">Latency</th>
                  <th className="px-5 py-3 font-semibold">Failed checks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {run.results.map((result) => (
                  <tr key={result.id}>
                    <td className="px-5 py-3 font-medium">{result.id}</td>
                    <td className="px-3 py-3 text-ink-soft">{humanize(result.category)}</td>
                    <td className="px-3 py-3">
                      {result.passed ? (
                        <Badge tone="success">
                          <CheckCircle2 className="h-3 w-3" aria-hidden /> Pass
                        </Badge>
                      ) : (
                        <Badge tone="danger">
                          <XCircle className="h-3 w-3" aria-hidden /> Fail
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{result.latency_ms} ms</td>
                    <td className="px-5 py-3 text-ink-soft">
                      {result.checks
                        .filter((check) => !check.passed)
                        .map((check) => `${check.name}${check.detail ? ` (${check.detail})` : ''}`)
                        .join(', ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
