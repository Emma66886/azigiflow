'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ArrowUp, LifeBuoy, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { BrandMark } from '@/components/brand';
import { GoalPin } from '@/components/member/goal-pin';
import { MessageText } from '@/components/member/message-text';
import { ResourcePin } from '@/components/member/resource-pin';
import { SuggestionChips } from '@/components/member/suggestion-chips';
import { Button } from '@/components/ui/button';
import { Badge, Notice, Skeleton } from '@/components/ui/feedback';
import { ApiError, newIdempotencyKey } from '@/lib/api';
import { formatTime, humanize } from '@/lib/format';
import {
  keys,
  useConversations,
  useGoals,
  useHelpRequests,
  useMessages,
  useRequestHelp,
  useTasks,
} from '@/lib/queries';
import { streamTurn } from '@/lib/sse';
import type { Message, TurnResult } from '@/lib/types';

interface PendingTurn {
  key: string;
  text: string;
  streamed: string;
  status: 'streaming' | 'failed';
  error?: string;
}

function ChatView() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const client = useQueryClient();
  const messages = useMessages(id);
  const conversations = useConversations();
  const goals = useGoals();
  const tasks = useTasks();
  const help = useHelpRequests();
  const requestHelp = useRequestHelp();

  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<PendingTurn | null>(null);
  const [latest, setLatest] = useState<TurnResult | null>(null);
  const autoSent = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);

  const conversation = conversations.data?.find((item) => item.id === id);
  const streaming = pending?.status === 'streaming';

  const send = useCallback(
    async (text: string, key = newIdempotencyKey('turn')) => {
      setPending({ key, text, streamed: '', status: 'streaming' });
      try {
        const result = await streamTurn(id, text, key, {
          onAccepted: () => undefined,
          onDelta: (delta) =>
            setPending((current) => current && { ...current, streamed: current.streamed + delta }),
        });
        setLatest(result);
        await Promise.all([
          client.invalidateQueries({ queryKey: keys.messages(id) }),
          client.invalidateQueries({ queryKey: keys.conversations }),
          client.invalidateQueries({ queryKey: keys.goals }),
          client.invalidateQueries({ queryKey: ['tasks'] }),
          client.invalidateQueries({ queryKey: keys.helpRequests }),
        ]);
        setPending(null);
      } catch (error) {
        await client.invalidateQueries({ queryKey: keys.messages(id) });
        setPending({
          key,
          text,
          streamed: '',
          status: 'failed',
          error:
            error instanceof ApiError ? error.message : 'Something went wrong. Please try again.',
        });
      }
    },
    [client, id],
  );

  useEffect(() => {
    const initial = searchParams.get('send');
    if (initial && !autoSent.current) {
      autoSent.current = true;
      router.replace(`/chat/${id}`);
      void send(initial);
    }
  }, [searchParams, id, router, send]);

  const history = useMemo(() => messages.data ?? [], [messages.data]);
  const pendingIsStored =
    pending && history.some((message) => message.client_request_id === pending.key);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [history.length, pending?.streamed]);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const text = draft.trim();
    if (!text || streaming) return;
    setDraft('');
    void send(text);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  // Replies record every goal they touched, including existing goals a new plan was merged into.
  const touchedGoalIds = new Set([
    ...history.flatMap((message) => (message.metadata.goal_ids as string[] | undefined) ?? []),
    ...(latest?.plan.goals.map((goal) => goal.id) ?? []),
  ]);
  const conversationGoals = (goals.data ?? []).filter(
    (goal) => goal.conversation_id === id || touchedGoalIds.has(goal.id),
  );
  const tasksForGoal = (goalId: string) =>
    (tasks.data ?? []).filter((task) => task.goal_id === goalId);
  const conversationCases = (help.data ?? []).filter((item) => item.conversation_id === id);
  const lastMessage = history.at(-1);
  const awaitingReply = !pending && lastMessage?.sender_type === 'member';

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <section className="flex min-h-[calc(100vh-12rem)] min-w-0 flex-col">
        <div className="mb-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <Link href="/chat" className="text-sm font-semibold text-ink-soft hover:text-ink">
              Conversations
            </Link>
            <h1 className="truncate font-display text-2xl font-semibold sm:text-3xl">
              {conversation?.title ?? 'Conversation'}
            </h1>
          </div>
        </div>

        <div
          className="flex-1 space-y-5 rounded-[2rem] bg-surface/70 p-4 sm:p-6"
          aria-live="polite"
        >
          {messages.isLoading && <Skeleton className="h-24 w-2/3" />}
          {!messages.isLoading && history.length === 0 && !pending && (
            <div className="py-10 text-center">
              <p className="font-display text-2xl font-semibold">What would you like help with?</p>
              <p className="mt-2 text-ink-soft">
                Describe it however you like. You can pick one of these to start.
              </p>
              <div className="mt-6 flex justify-center">
                <SuggestionChips />
              </div>
            </div>
          )}

          {history.map((message) => (
            <Bubble key={message.id} message={message} />
          ))}

          {pending && !pendingIsStored && (
            <Bubble message={{ sender_type: 'member', content: pending.text }} />
          )}
          {pending?.status === 'streaming' && (
            <AssistantBubble>
              {pending.streamed ? (
                <>
                  <MessageText text={pending.streamed} />
                  <span
                    className="ml-0.5 inline-block h-5 w-0.5 translate-y-1 animate-caret bg-ink"
                    aria-hidden
                  />
                </>
              ) : (
                <span className="inline-flex gap-1.5 py-1" aria-label="AggiFlow is thinking">
                  {[0, 1, 2].map((dot) => (
                    <span
                      key={dot}
                      className="h-2 w-2 animate-bounce rounded-full bg-ink-faint"
                      style={{ animationDelay: `${dot * 120}ms` }}
                    />
                  ))}
                </span>
              )}
            </AssistantBubble>
          )}
          {pending?.status === 'failed' && (
            <Notice
              tone="warning"
              title="No reply yet"
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<RotateCcw className="h-4 w-4" />}
                  onClick={() => send(pending.text, pending.key)}
                >
                  Try again
                </Button>
              }
            >
              {pending.error}
            </Notice>
          )}
          {awaitingReply && lastMessage && (
            <Notice
              tone="warning"
              title="This message has no reply yet"
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<RotateCcw className="h-4 w-4" />}
                  onClick={() =>
                    send(lastMessage.content, lastMessage.client_request_id ?? undefined)
                  }
                >
                  Ask again
                </Button>
              }
            >
              The assistant could not answer last time. Nothing in your plan was changed.
            </Notice>
          )}
          <div ref={bottom} className="scroll-mb-44 lg:scroll-mb-32" />
        </div>

        <form onSubmit={submit} className="sticky bottom-20 mt-4 lg:bottom-4">
          <div className="relative rounded-[1.75rem] bg-surface shadow-[var(--shadow-lift)]">
            <label htmlFor="composer" className="sr-only">
              Message
            </label>
            <textarea
              id="composer"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
              rows={2}
              maxLength={4000}
              aria-describedby="composer-hint"
              placeholder="Write a message"
              className="block w-full resize-none rounded-[1.75rem] bg-transparent px-5 py-4 pr-16 text-[1.02rem] placeholder:text-ink-faint focus:outline-none sm:px-6"
            />
            <button
              type="submit"
              disabled={!draft.trim() || streaming}
              aria-label="Send"
              className="absolute bottom-3 right-3 inline-flex h-11 w-11 items-center justify-center rounded-full bg-brand text-white hover:bg-brand-strong disabled:bg-sunken-strong disabled:text-ink-faint"
            >
              <ArrowUp className="h-5 w-5" />
            </button>
          </div>
          <p id="composer-hint" className="mt-1.5 hidden px-6 text-xs text-ink-faint sm:block">
            Press Enter to send, or Shift and Enter for a new line.
          </p>
        </form>
      </section>

      <aside className="min-w-0 space-y-5 lg:sticky lg:top-24 lg:self-start">
        <div>
          <h2 className="font-display text-xl font-semibold">From this conversation</h2>
          <p className="text-sm text-ink-soft">Plans you agree on are saved to your board.</p>
        </div>

        {latest?.plan.status === 'rejected' && (
          <Notice tone="warning" title="Nothing was saved from the last reply">
            The suggested plan did not pass our checks. You can ask again.
          </Notice>
        )}
        {latest && latest.plan.rejected_items > 0 && latest.plan.status === 'partial' && (
          <Notice tone="info">
            Some suggestions were left out because they did not pass our checks.
          </Notice>
        )}

        {conversationCases.map((item) => (
          <Link key={item.id} href={`/help/${item.id}`} className="pin pin-hover block p-5">
            <div className="flex items-center gap-2">
              <LifeBuoy className="h-5 w-5 text-brand" aria-hidden />
              <span className="font-semibold">Concierge request</span>
              <Badge tone={item.priority === 'urgent' ? 'danger' : 'info'} className="ml-auto">
                {humanize(item.status)}
              </Badge>
            </div>
            <p className="mt-2 text-[0.95rem] text-ink-soft">
              {item.status === 'open'
                ? 'A member of the team will pick this up soon.'
                : 'Your concierge is on it.'}
            </p>
          </Link>
        ))}

        {conversationGoals.length === 0 && conversationCases.length === 0 ? (
          <div className="rounded-[var(--radius-pin)] border border-dashed border-line p-6 text-center text-ink-soft">
            Goals and steps from this chat will appear here.
          </div>
        ) : (
          conversationGoals.map((goal) => (
            <GoalPin key={goal.id} goal={goal} tasks={tasksForGoal(goal.id)} />
          ))
        )}

        {latest && latest.resources.length > 0 && (
          <div className="space-y-3">
            <h3 className="font-semibold">Places that may help</h3>
            {latest.resources.map((resource) => (
              <ResourcePin key={resource.id} resource={resource} compact />
            ))}
            <p className="text-xs text-ink-faint">{latest.resource_disclaimer}</p>
          </div>
        )}

        {conversationCases.length === 0 && history.length > 0 && (
          <Button
            variant="outline"
            className="w-full"
            icon={<LifeBuoy className="h-4 w-4" />}
            loading={requestHelp.isPending}
            onClick={() =>
              requestHelp.mutate({
                message: conversation?.title ?? 'Help with this conversation',
                conversation_id: id,
                idempotencyKey: `help-${id}`,
              })
            }
          >
            Ask a person to help with this
          </Button>
        )}
      </aside>
    </div>
  );
}

function Bubble({
  message,
}: {
  message: Pick<Message, 'sender_type' | 'content'> & Partial<Message>;
}) {
  if (message.sender_type === 'member') {
    return (
      <div className="flex animate-rise justify-end">
        <div className="min-w-0 max-w-[85%] whitespace-pre-line rounded-[1.5rem] rounded-br-md bg-ink px-4 py-3 text-[1.02rem] leading-relaxed text-white wrap-anywhere sm:px-5 sm:py-3.5">
          {message.content}
          {message.created_at && (
            <p className="mt-1 text-right text-xs text-white/55">
              {formatTime(message.created_at)}
            </p>
          )}
        </div>
      </div>
    );
  }
  const status = message.metadata?.plan_status as string | undefined;
  return (
    <AssistantBubble footer={message.created_at ? formatTime(message.created_at) : undefined}>
      <MessageText text={message.content} />
      {status === 'accepted' && (
        <p className="mt-3">
          <Badge tone="success">Added to your board</Badge>
        </p>
      )}
    </AssistantBubble>
  );
}

function AssistantBubble({ children, footer }: { children: React.ReactNode; footer?: string }) {
  return (
    <div className="flex animate-rise items-start gap-3">
      <BrandMark className="mt-1 h-8 w-8 shrink-0" />
      <div className="min-w-0 max-w-[88%] rounded-[1.5rem] rounded-tl-md bg-surface px-4 py-3.5 text-[1.02rem] leading-relaxed wrap-anywhere shadow-[var(--shadow-pin)] sm:px-5 sm:py-4">
        {children}
        {footer && <p className="mt-2 text-xs text-ink-faint">{footer}</p>}
      </div>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense>
      <ChatView />
    </Suspense>
  );
}
