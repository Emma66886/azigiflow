'use client';

import { ArrowLeft, MessagesSquare } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { CaseProgress, STATUS_COPY } from '@/components/member/case-progress';
import { ButtonLink } from '@/components/ui/button';
import { Avatar, Badge, Notice, Skeleton } from '@/components/ui/feedback';
import { ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useHelpRequest } from '@/lib/queries';

export default function HelpRequestPage() {
  const { id } = useParams<{ id: string }>();
  const request = useHelpRequest(id);

  if (request.isLoading) return <Skeleton className="h-80" />;
  if (request.error || !request.data) {
    return (
      <Notice tone="danger" title="We could not open this request">
        {request.error instanceof ApiError ? request.error.message : 'Please try again.'}
      </Notice>
    );
  }
  const data = request.data;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        href="/help"
        className="inline-flex items-center gap-1.5 font-semibold text-ink-soft hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" /> Help
      </Link>

      <section className="pin space-y-5 p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          {data.priority === 'urgent' && <Badge tone="danger">Urgent</Badge>}
          <span className="text-sm text-ink-faint">
            Requested {formatDateTime(data.created_at)}
          </span>
        </div>
        <h1 className="font-display text-3xl font-semibold leading-snug">{data.title}</h1>
        {data.your_request && (
          <blockquote className="rounded-2xl bg-sunken px-5 py-4 text-[1.02rem] leading-relaxed">
            <p className="mb-1 text-sm font-semibold text-ink-soft">You wrote</p>
            {data.your_request}
          </blockquote>
        )}
        <CaseProgress status={data.status} />
        <p className="text-ink-soft">
          {STATUS_COPY[data.status]}
          {data.assignee_name && ` Your concierge is ${data.assignee_name}.`}
        </p>
        {data.conversation_id && (
          <ButtonLink
            href={`/chat/${data.conversation_id}`}
            variant="secondary"
            icon={<MessagesSquare className="h-4 w-4" />}
          >
            Open the conversation
          </ButtonLink>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-2xl font-semibold">Updates</h2>
        {data.updates.length === 0 ? (
          <p className="text-ink-soft">
            No updates yet. We will email you when your concierge writes.
          </p>
        ) : (
          <ol className="space-y-3">
            {data.updates.map((update) => (
              <li key={update.id} className="pin flex gap-4 p-5">
                <Avatar name={data.assignee_name ?? 'Concierge'} />
                <div>
                  <p className="font-semibold">
                    {data.assignee_name ?? 'Your concierge'}{' '}
                    <span className="font-normal text-ink-faint">
                      {formatDateTime(update.created_at)}
                    </span>
                  </p>
                  <p className="mt-1 whitespace-pre-line leading-relaxed">{update.body}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
