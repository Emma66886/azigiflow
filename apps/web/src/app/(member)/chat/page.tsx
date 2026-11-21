'use client';

import { MessagesSquare, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, IconButton } from '@/components/ui/button';
import { EmptyState, Skeleton } from '@/components/ui/feedback';
import { formatRelative } from '@/lib/format';
import { useConversations, useCreateConversation, useDeleteConversation } from '@/lib/queries';

export default function ConversationsPage() {
  const conversations = useConversations();
  const create = useCreateConversation();
  const remove = useDeleteConversation();
  const router = useRouter();

  const start = async () => {
    const conversation = await create.mutateAsync();
    router.push(`/chat/${conversation.id}`);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-semibold">Conversations</h1>
          <p className="mt-1 text-ink-soft">Everything you have talked through with AggiFlow.</p>
        </div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={start} loading={create.isPending}>
          New
        </Button>
      </div>

      {conversations.isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} className="h-20" />
          ))}
        </div>
      ) : (conversations.data ?? []).length === 0 ? (
        <EmptyState icon={<MessagesSquare className="h-6 w-6" />} title="No conversations yet">
          Start one and describe something you would like to get done.
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {conversations.data!.map((conversation) => (
            <li key={conversation.id} className="pin pin-hover flex items-center gap-2 pr-2">
              <Link href={`/chat/${conversation.id}`} className="min-w-0 flex-1 p-5">
                <p className="truncate text-lg font-semibold">{conversation.title}</p>
                {conversation.last_message && (
                  <p className="mt-0.5 truncate text-ink-soft">{conversation.last_message}</p>
                )}
                <p className="mt-1 text-sm text-ink-faint">
                  {formatRelative(conversation.updated_at)}
                </p>
              </Link>
              <IconButton
                label={`Delete "${conversation.title}"`}
                onClick={() => {
                  if (
                    window.confirm(
                      'Delete this conversation and its messages? Goals you saved will stay on your board.',
                    )
                  ) {
                    remove.mutate(conversation.id);
                  }
                }}
              >
                <Trash2 className="h-5 w-5 text-ink-soft" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
