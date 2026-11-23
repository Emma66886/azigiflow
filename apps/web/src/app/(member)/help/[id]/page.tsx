'use client';

import { ArrowLeft, MessagesSquare, Send } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { CaseProgress, STATUS_COPY } from '@/components/member/case-progress';
import { Button, ButtonLink } from '@/components/ui/button';
import { Avatar, Badge, Notice, Skeleton } from '@/components/ui/feedback';
import { Textarea } from '@/components/ui/field';
import { ApiError, newIdempotencyKey } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { useHelpRequest, useReplyToConcierge } from '@/lib/queries';
import type { HelpRequestDetail, HelpRequestMessage } from '@/lib/types';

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

      <Thread data={data} />
    </div>
  );
}

function Thread({ data }: { data: HelpRequestDetail }) {
  const concierge = data.assignee_name ?? 'your concierge';
  return (
    <section className="pin p-6 sm:p-8" aria-labelledby="messages-heading">
      <h2 id="messages-heading" className="font-display text-2xl font-semibold">
        Messages
      </h2>
      <p className="mt-1 text-ink-soft">
        {data.assignee_name
          ? `Write to ${data.assignee_name} here. Their replies appear as soon as they are sent.`
          : 'A concierge will reply here once they pick up your request. You can add details now.'}
      </p>

      <div role="log" aria-live="polite" aria-label={`Messages with ${concierge}`}>
        {data.messages.length > 0 && (
          <ol className="mt-6 space-y-4">
            {data.messages.map((message) => (
              <ThreadMessage key={message.id} message={message} />
            ))}
          </ol>
        )}
      </div>

      {data.can_reply ? (
        <ReplyForm requestId={data.id} waiting={data.status === 'waiting_on_member'} />
      ) : (
        <Notice tone="info" className="mt-6">
          This request is closed. If you need more help, you can{' '}
          <Link href="/help" className="font-semibold underline underline-offset-2">
            ask for a person again
          </Link>
          .
        </Notice>
      )}
    </section>
  );
}

function ThreadMessage({ message }: { message: HelpRequestMessage }) {
  const mine = message.from === 'member';
  const author = mine ? 'You' : (message.author_name ?? 'Your concierge');
  return (
    <li className={cn('flex gap-3', mine && 'flex-row-reverse')}>
      {!mine && <Avatar name={author} />}
      <div className={cn('max-w-[85%] sm:max-w-[75%]', mine && 'text-right')}>
        <p className="mb-1 text-sm text-ink-faint">
          <span className="font-semibold text-ink-soft">{author}</span>{' '}
          {formatDateTime(message.created_at)}
        </p>
        <p
          className={cn(
            'whitespace-pre-line rounded-2xl px-4 py-3 text-left leading-relaxed',
            mine ? 'bg-ink text-white' : 'bg-sunken',
          )}
        >
          {message.body}
        </p>
      </div>
    </li>
  );
}

function ReplyForm({ requestId, waiting }: { requestId: string; waiting: boolean }) {
  const reply = useReplyToConcierge(requestId);
  const [body, setBody] = useState('');
  // A retry of the same text reuses its key, so a reply that reached the server
  // before the connection failed is not stored twice.
  const attempt = useRef<{ body: string; key: string } | null>(null);

  const send = () => {
    const text = body.trim();
    if (!text || reply.isPending) return;
    if (attempt.current?.body !== text) {
      attempt.current = { body: text, key: newIdempotencyKey('reply') };
    }
    reply.mutate(
      { body: text, idempotencyKey: attempt.current.key },
      {
        onSuccess: () => {
          attempt.current = null;
          setBody('');
        },
      },
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    send();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  };

  return (
    <form onSubmit={submit} className="mt-6 space-y-3 border-t border-line pt-6">
      <label htmlFor="reply" className="block text-sm font-semibold">
        {waiting ? 'Your concierge is waiting for your reply' : 'Send a message'}
      </label>
      <Textarea
        id="reply"
        value={body}
        maxLength={2000}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={onKeyDown}
        aria-describedby="reply-hint"
      />
      {reply.error && (
        <Notice tone="danger">
          {reply.error instanceof ApiError
            ? reply.error.message
            : 'Your message was not sent. Please try again.'}
        </Notice>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p id="reply-hint" className="text-sm text-ink-faint">
          Press Enter to send, or Shift and Enter for a new line.
        </p>
        <Button
          type="submit"
          icon={<Send className="h-4 w-4" />}
          loading={reply.isPending}
          disabled={!body.trim()}
        >
          Send
        </Button>
      </div>
    </form>
  );
}
