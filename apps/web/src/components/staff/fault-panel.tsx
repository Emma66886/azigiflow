'use client';

import { FlaskConical, Zap } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Notice } from '@/components/ui/feedback';
import { Select } from '@/components/ui/field';
import { ApiError } from '@/lib/api';
import { useFaultMutations, useFaults } from '@/lib/queries';
import type { FaultState } from '@/lib/types';

const TARGETS: { target: FaultState['target']; label: string; modes: FaultState['mode'][] }[] = [
  { target: 'llm', label: 'Model provider', modes: ['unavailable', 'timeout', 'malformed'] },
  { target: 'email', label: 'Email provider', modes: ['unavailable'] },
  { target: 'sms', label: 'SMS gateway', modes: ['unavailable'] },
];

const MODE_LABEL: Record<FaultState['mode'], string> = {
  unavailable: 'Returns 503',
  timeout: 'Times out',
  malformed: 'Malformed plan',
};

/** Arms deliberate, self-disarming failures so retries and dead-lettering can be demonstrated live. */
export function FaultPanel() {
  const faults = useFaults();
  const { arm, clear } = useFaultMutations();
  const [choices, setChoices] = useState<
    Record<string, { mode: FaultState['mode']; count: number }>
  >({});

  if (faults.data && !faults.data.enabled) {
    return (
      <Notice tone="info" title="Fault injection is off">
        Set FAULT_INJECTION_ENABLED=true to demonstrate retries and dead-lettering.
      </Notice>
    );
  }

  const error = [arm.error, clear.error].find((item) => item instanceof ApiError) as
    ApiError | undefined;

  return (
    <section className="rounded-[1.25rem] bg-surface p-5 shadow-[var(--shadow-pin)]">
      <h3 className="flex items-center gap-2 font-semibold">
        <FlaskConical className="h-4.5 w-4.5" aria-hidden /> Failure drills
      </h3>
      <p className="mt-1 text-sm text-ink-soft">
        Make the next few calls to an adapter fail, then watch retries, backoff and the dead-letter
        queue respond.
      </p>
      <ul className="mt-4 divide-y divide-line">
        {TARGETS.map(({ target, label, modes }) => {
          const armed = faults.data?.data.find((fault) => fault.target === target);
          const choice = choices[target] ?? { mode: modes[0]!, count: 2 };
          return (
            <li key={target} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-36 flex-1">
                <p className="font-medium">{label}</p>
                {armed ? (
                  <Badge tone="warning" className="mt-1">
                    <Zap className="h-3 w-3" aria-hidden /> {MODE_LABEL[armed.mode]},{' '}
                    {armed.remaining} left
                  </Badge>
                ) : (
                  <p className="text-sm text-ink-faint">Healthy</p>
                )}
              </div>
              {armed ? (
                <Button size="sm" variant="secondary" onClick={() => clear.mutate(target)}>
                  Disarm
                </Button>
              ) : (
                <>
                  <label className="sr-only" htmlFor={`${target}-mode`}>
                    Failure mode
                  </label>
                  <Select
                    id={`${target}-mode`}
                    className="h-9 w-40 py-1 text-sm"
                    value={choice.mode}
                    onChange={(event) =>
                      setChoices({
                        ...choices,
                        [target]: { ...choice, mode: event.target.value as FaultState['mode'] },
                      })
                    }
                  >
                    {modes.map((mode) => (
                      <option key={mode} value={mode}>
                        {MODE_LABEL[mode]}
                      </option>
                    ))}
                  </Select>
                  <label className="sr-only" htmlFor={`${target}-count`}>
                    Number of failures
                  </label>
                  <Select
                    id={`${target}-count`}
                    className="h-9 w-24 py-1 text-sm"
                    value={choice.count}
                    onChange={(event) =>
                      setChoices({
                        ...choices,
                        [target]: { ...choice, count: Number(event.target.value) },
                      })
                    }
                  >
                    {[1, 2, 3, 5, 10].map((count) => (
                      <option key={count} value={count}>
                        {count}x
                      </option>
                    ))}
                  </Select>
                  <Button size="sm" onClick={() => arm.mutate({ target, ...choice })}>
                    Arm
                  </Button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {error && <Notice tone="danger">{error.message}</Notice>}
    </section>
  );
}
