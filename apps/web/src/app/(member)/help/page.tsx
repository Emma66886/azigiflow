'use client';

import { LifeBuoy, PhoneCall } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { CaseProgress, STATUS_COPY } from '@/components/member/case-progress';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, Notice, Skeleton } from '@/components/ui/feedback';
import { Field, Textarea } from '@/components/ui/field';
import { ApiError, newIdempotencyKey } from '@/lib/api';
import { formatRelative } from '@/lib/format';
import { useHelpRequests, useRequestHelp } from '@/lib/queries';

export default function HelpPage() {
  const requests = useHelpRequests();
  const requestHelp = useRequestHelp();
  const [message, setMessage] = useState('');
  const [key, setKey] = useState(() => newIdempotencyKey('help'));
  const [sent, setSent] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await requestHelp.mutateAsync({ message, conversation_id: null, idempotencyKey: key });
    setMessage('');
    setKey(newIdempotencyKey('help'));
    setSent(true);
  };

  const error = requestHelp.error instanceof ApiError ? requestHelp.error : null;

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[26rem_minmax(0,1fr)]">
      <section className="space-y-5">
        <div>
          <h1 className="font-display text-4xl font-semibold">Help from a person</h1>
          <p className="mt-2 text-ink-soft">
            Our concierge team can coordinate things the assistant cannot, like contacting a service
            or talking something through.
          </p>
        </div>
        <Notice tone="danger" title="In an emergency">
          Call your local emergency number (911 in the US) rather than waiting for a reply here.
        </Notice>
        <form onSubmit={submit} className="pin space-y-4 p-5">
          <Field label="What would you like help with?" hint="A sentence or two is plenty.">
            {(props) => (
              <Textarea
                required
                minLength={3}
                maxLength={1000}
                value={message}
                onChange={(event) => {
                  setMessage(event.target.value);
                  setSent(false);
                }}
                {...props}
              />
            )}
          </Field>
          {error && <Notice tone="danger">{error.message}</Notice>}
          {sent && (
            <Notice tone="success">
              Thanks. A concierge will pick this up. Open your request to message them.
            </Notice>
          )}
          <Button
            type="submit"
            className="w-full"
            icon={<PhoneCall className="h-4 w-4" />}
            loading={requestHelp.isPending}
          >
            Ask for a person
          </Button>
        </form>
      </section>

      <section className="space-y-4">
        <h2 className="font-display text-2xl font-semibold">Your requests</h2>
        {requests.isLoading ? (
          <Skeleton className="h-40" />
        ) : (requests.data ?? []).length === 0 ? (
          <EmptyState icon={<LifeBuoy className="h-6 w-6" />} title="No requests yet">
            When you ask for a person, or the assistant suggests one, it shows up here.
          </EmptyState>
        ) : (
          <ul className="space-y-3">
            {requests.data!.map((item) => (
              <li key={item.id}>
                <Link href={`/help/${item.id}`} className="pin pin-hover block space-y-4 p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    {item.priority === 'urgent' && <Badge tone="danger">Urgent</Badge>}
                    <span className="text-sm text-ink-faint">
                      {formatRelative(item.created_at)}
                    </span>
                  </div>
                  <div>
                    <p className="text-[1.02rem] font-semibold">{item.title}</p>
                    {item.your_request && (
                      <p className="mt-1 line-clamp-2 text-ink-soft">
                        &ldquo;{item.your_request}&rdquo;
                      </p>
                    )}
                  </div>
                  <CaseProgress status={item.status} />
                  <p className="text-sm text-ink-soft">{STATUS_COPY[item.status]}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
