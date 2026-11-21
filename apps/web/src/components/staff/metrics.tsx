import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export const formatCount = (value: number) =>
  value < 10_000 ? value.toLocaleString('en-US') : compact.format(value);

export function StatTile({
  label,
  value,
  detail,
  tone = 'default',
  icon,
}: {
  label: string;
  value: string;
  detail?: ReactNode;
  tone?: 'default' | 'warning' | 'danger';
  icon?: ReactNode;
}) {
  return (
    <div
      className={cn(
        'rounded-[1.25rem] bg-surface p-5 shadow-[var(--shadow-pin)]',
        tone === 'warning' && 'ring-2 ring-warning/40',
        tone === 'danger' && 'ring-2 ring-danger/40',
      )}
    >
      <p className="flex items-center gap-1.5 text-sm font-semibold text-ink-soft">
        {icon}
        {label}
      </p>
      <p className="mt-2 font-sans text-[2rem] font-semibold leading-none tracking-tight text-ink">
        {value}
      </p>
      {detail && <p className="mt-2 text-sm text-ink-faint">{detail}</p>}
    </div>
  );
}

/**
 * A meter list: one row per part with its name, a bar and its figure. Bars
 * share one baseline and one hue, so rows compare by length; the figure is
 * text, so nothing depends on colour.
 */
export function MeterList({
  title,
  rows,
  emptyLabel = 'Nothing recorded in this window.',
  formatValue = formatCount,
}: {
  title: string;
  rows: { label: string; value: number }[];
  emptyLabel?: string;
  formatValue?: (value: number) => string;
}) {
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const max = Math.max(1, ...rows.map((row) => row.value));
  const sorted = [...rows].sort((a, b) => b.value - a.value);

  return (
    <section className="rounded-[1.25rem] bg-surface p-5 shadow-[var(--shadow-pin)]">
      <h3 className="font-semibold">{title}</h3>
      {total === 0 ? (
        <p className="mt-3 text-sm text-ink-faint">{emptyLabel}</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {sorted.map((row) => {
            const share = Math.round((row.value / total) * 100);
            return (
              <li
                key={row.label}
                className="group relative grid grid-cols-[minmax(7rem,10rem)_1fr_3.5rem] items-center gap-3"
              >
                <span className="truncate text-sm text-ink-soft">{row.label}</span>
                <span className="h-4 rounded-sm bg-sunken" aria-hidden>
                  <span
                    className="block h-full rounded-l-none rounded-r-[4px] bg-info transition-[width] duration-500"
                    style={{
                      width: `${(row.value / max) * 100}%`,
                      minWidth: row.value > 0 ? 3 : 0,
                    }}
                  />
                </span>
                <span className="text-right text-sm font-semibold tabular-nums">
                  {formatValue(row.value)}
                </span>
                <span
                  role="tooltip"
                  className="pointer-events-none absolute -top-9 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs font-medium text-white group-hover:block"
                >
                  {row.label}: {formatValue(row.value)} ({share}%)
                </span>
                <span className="sr-only">
                  {row.label}: {formatValue(row.value)}, {share}% of {formatValue(total)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
