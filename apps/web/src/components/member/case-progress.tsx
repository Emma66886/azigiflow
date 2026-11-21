import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { CaseStatus } from '@/lib/types';

const STEPS: { label: string; statuses: CaseStatus[] }[] = [
  { label: 'Received', statuses: ['open'] },
  { label: 'Picked up', statuses: ['assigned'] },
  { label: 'In progress', statuses: ['in_progress', 'waiting_on_member'] },
  { label: 'Resolved', statuses: ['resolved'] },
];

export function CaseProgress({ status }: { status: CaseStatus }) {
  const current = STEPS.findIndex((step) => step.statuses.includes(status));
  return (
    <ol className="grid grid-cols-4 gap-2" aria-label="Request progress">
      {STEPS.map((step, index) => {
        const reached = current >= index;
        return (
          <li
            key={step.label}
            className="space-y-2"
            aria-current={current === index ? 'step' : undefined}
          >
            <div
              className={cn('flex h-1.5 rounded-full', reached ? 'bg-ink' : 'bg-sunken-strong')}
            />
            <p
              className={cn(
                'flex items-center gap-1 text-sm font-semibold',
                reached ? 'text-ink' : 'text-ink-faint',
              )}
            >
              {reached && index < current && <Check className="h-3.5 w-3.5" aria-hidden />}
              {step.label}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

export const STATUS_COPY: Record<CaseStatus, string> = {
  open: 'Waiting for a concierge to pick this up.',
  assigned: 'A concierge has picked this up.',
  in_progress: 'Your concierge is working on it.',
  waiting_on_member: 'Your concierge is waiting to hear from you.',
  resolved: 'This request has been resolved.',
  cancelled: 'This request was closed.',
};
