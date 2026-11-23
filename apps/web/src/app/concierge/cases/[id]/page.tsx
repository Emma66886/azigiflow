'use client';

import { ArrowLeft, Clock, EyeOff, Hand, Lock, Reply, Send } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { MessageText } from '@/components/member/message-text';
import { PRIORITY_TONE, REASON_LABEL, STATUS_TONE } from '@/components/staff/case-labels';
import { Button } from '@/components/ui/button';
import { Badge, Notice, Skeleton } from '@/components/ui/feedback';
import { Select, Textarea } from '@/components/ui/field';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDateTime, humanize } from '@/lib/format';
import { useMe, useStaffCase, useStaffCaseMutations } from '@/lib/queries';
import type { CasePriority, CaseStatus, StaffCaseDetail } from '@/lib/types';

const NEXT_STATUSES: Partial<Record<CaseStatus, { status: CaseStatus; label: string }[]>> = {
  assigned: [
    { status: 'in_progress', label: 'Start working' },
    { status: 'resolved', label: 'Resolve' },
  ],
  in_progress: [
    { status: 'waiting_on_member', label: 'Waiting on member' },
    { status: 'resolved', label: 'Resolve' },
  ],
  waiting_on_member: [
    { status: 'in_progress', label: 'Back in progress' },
    { status: 'resolved', label: 'Resolve' },
  ],
  resolved: [{ status: 'in_progress', label: 'Reopen' }],
};

function memberLocalTime(timezone: string) {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: 'numeric',
      minute: '2-digit',
      weekday: 'short',
    }).format(new Date());
  } catch {
    return null;
  }
}

export default function CaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: me } = useMe();
  const detail = useStaffCase(id);
  const { update, addNote } = useStaffCaseMutations(id);

  if (detail.isLoading) return <Skeleton className="h-96" />;
  if (detail.error || !detail.data) {
    return (
      <Notice tone="danger" title="This case is not available">
        {detail.error instanceof ApiError
          ? detail.error.message
          : 'It may have been claimed by someone else.'}
      </Notice>
    );
  }
  const data = detail.data;
  const isMine = data.assignee?.id === me?.user.id;
  const canManage = isMine || me?.user.role === 'admin';
  const mutationError = [update.error, addNote.error].find((error) => error instanceof ApiError) as
    ApiError | undefined;

  return (
    <div className="space-y-6">
      <Link
        href="/concierge"
        className="inline-flex items-center gap-1.5 font-semibold text-ink-soft hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" /> Cases
      </Link>

      <section className="pin space-y-5 p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={PRIORITY_TONE[data.priority]}>{humanize(data.priority)} priority</Badge>
          <Badge tone="neutral">{REASON_LABEL[data.reason]}</Badge>
          <Badge tone={STATUS_TONE[data.status]}>{humanize(data.status)}</Badge>
          <span className="text-sm text-ink-faint">Opened {formatDateTime(data.created_at)}</span>
        </div>
        <h1 className="font-display text-3xl font-semibold leading-snug">{data.summary}</h1>
        <dl className="grid gap-4 text-[0.95rem] sm:grid-cols-3">
          <div>
            <dt className="text-sm font-semibold text-ink-faint">Member</dt>
            <dd className="font-semibold">{data.member.display_name}</dd>
          </div>
          <div>
            <dt className="text-sm font-semibold text-ink-faint">Their local time</dt>
            <dd className="flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-ink-faint" aria-hidden />
              {memberLocalTime(data.member.timezone) ?? data.member.timezone}
            </dd>
          </div>
          <div>
            <dt className="text-sm font-semibold text-ink-faint">Assigned to</dt>
            <dd>{data.assignee ? (isMine ? 'You' : data.assignee.display_name) : 'Nobody yet'}</dd>
          </div>
        </dl>

        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-5">
          {data.status === 'open' && !data.assignee && (
            <Button
              icon={<Hand className="h-4 w-4" />}
              loading={update.isPending}
              onClick={() => update.mutate({ action: 'claim' })}
            >
              Claim this case
            </Button>
          )}
          {canManage &&
            (NEXT_STATUSES[data.status] ?? []).map((option) => (
              <Button
                key={option.status}
                variant={option.status === 'resolved' ? 'primary' : 'secondary'}
                disabled={update.isPending}
                onClick={() => update.mutate({ status: option.status })}
              >
                {option.label}
              </Button>
            ))}
          {canManage && data.status === 'assigned' && (
            <Button
              variant="ghost"
              disabled={update.isPending}
              onClick={() => update.mutate({ action: 'release' })}
            >
              Release to queue
            </Button>
          )}
          {canManage && !['resolved', 'cancelled'].includes(data.status) && (
            <div className="ml-auto flex items-center gap-2">
              <label htmlFor="priority" className="text-sm font-semibold text-ink-soft">
                Priority
              </label>
              <Select
                id="priority"
                value={data.priority}
                onChange={(event) =>
                  update.mutate({ priority: event.target.value as CasePriority })
                }
                className="h-10 w-36 py-1.5"
              >
                {(['urgent', 'high', 'normal', 'low'] as const).map((priority) => (
                  <option key={priority} value={priority}>
                    {humanize(priority)}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>
        {mutationError && <Notice tone="danger">{mutationError.message}</Notice>}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <ConversationContext data={data} />
        <Notes
          data={data}
          canWrite={canManage}
          onAdd={(type, body) => addNote.mutateAsync({ type, body })}
          pending={addNote.isPending}
        />
      </div>
    </div>
  );
}

function ConversationContext({ data }: { data: StaffCaseDetail }) {
  return (
    <section className="pin space-y-4 p-6">
      <h2 className="font-display text-xl font-semibold">Conversation context</h2>
      {!data.context_available ? (
        <Notice tone="info" title="Claim the case to see the conversation">
          Members&apos; messages are only shown to the concierge assigned to their case.
        </Notice>
      ) : (data.messages ?? []).length === 0 ? (
        <p className="text-ink-soft">This request was made without a conversation.</p>
      ) : (
        <ol className="space-y-3">
          {data.messages!.map((message) => (
            <li
              key={message.id}
              className={cn(
                'rounded-2xl px-4 py-3 text-[0.95rem] leading-relaxed',
                message.sender_type === 'member' ? 'bg-ink text-white' : 'bg-sunken',
              )}
            >
              <p
                className={cn(
                  'mb-1 text-xs font-semibold',
                  message.sender_type === 'member' ? 'text-white/60' : 'text-ink-faint',
                )}
              >
                {message.sender_type === 'member' ? data.member.display_name : 'Assistant'} ·{' '}
                {formatDateTime(message.created_at)}
              </p>
              <MessageText text={message.content} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Notes({
  data,
  canWrite,
  onAdd,
  pending,
}: {
  data: StaffCaseDetail;
  canWrite: boolean;
  onAdd: (type: 'internal' | 'member_update', body: string) => Promise<unknown>;
  pending: boolean;
}) {
  const [body, setBody] = useState('');
  const [type, setType] = useState<'internal' | 'member_update'>('member_update');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!body.trim()) return;
    await onAdd(type, body.trim());
    setBody('');
  };

  return (
    <section className="pin flex flex-col p-6">
      <h2 className="font-display text-xl font-semibold">Activity</h2>
      <div role="log" aria-live="polite" aria-label="Case activity" className="mt-4 flex-1">
        <ol className="space-y-3">
          {data.notes.map((note) => (
            <li
              key={note.id}
              className={cn(
                'rounded-2xl p-4',
                note.type === 'system' && 'bg-sunken/60 text-ink-soft',
                note.type === 'internal' && 'border border-dashed border-line',
                note.type === 'member_update' && 'bg-info-soft',
                note.type === 'member_reply' && 'bg-ink text-white',
              )}
            >
              <p
                className={cn(
                  'mb-1 flex items-center gap-1.5 text-xs font-semibold',
                  note.type === 'member_reply' ? 'text-white/60' : 'text-ink-faint',
                )}
              >
                {note.type === 'internal' && <EyeOff className="h-3.5 w-3.5" aria-hidden />}
                {note.type === 'member_update' && <Send className="h-3.5 w-3.5" aria-hidden />}
                {note.type === 'member_reply' && <Reply className="h-3.5 w-3.5" aria-hidden />}
                {note.type === 'system' ? 'System' : note.author_name}
                {note.type === 'internal' && ' · internal note'}
                {note.type === 'member_update' && ' · sent to member'}
                {note.type === 'member_reply' && ' · from the member'}
                <span className="ml-auto font-normal">{formatDateTime(note.created_at)}</span>
              </p>
              <p className="whitespace-pre-line text-[0.95rem]">{note.body}</p>
            </li>
          ))}
        </ol>
      </div>

      {canWrite ? (
        <form onSubmit={submit} className="mt-5 space-y-3 border-t border-line pt-5">
          <div role="radiogroup" aria-label="Note type" className="flex gap-2">
            {(
              [
                ['member_update', 'Message to member'],
                ['internal', 'Internal note'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={type === value}
                onClick={() => setType(value)}
                className={cn(
                  'rounded-full px-4 py-2 text-sm font-semibold',
                  type === value ? 'bg-ink text-white' : 'bg-sunken hover:bg-sunken-strong',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <label htmlFor="note" className="sr-only">
            Note
          </label>
          <Textarea
            id="note"
            value={body}
            maxLength={2000}
            onChange={(event) => setBody(event.target.value)}
            placeholder={
              type === 'member_update'
                ? 'The member sees this straight away, and by email if they have it turned on.'
                : 'Only staff can see this.'
            }
          />
          <div className="flex justify-end">
            <Button type="submit" loading={pending} disabled={!body.trim()}>
              {type === 'member_update' ? 'Send to member' : 'Save note'}
            </Button>
          </div>
        </form>
      ) : (
        <p className="mt-5 flex items-center gap-2 border-t border-line pt-5 text-sm text-ink-soft">
          <Lock className="h-4 w-4" aria-hidden /> Claim this case to add notes.
        </p>
      )}
    </section>
  );
}
