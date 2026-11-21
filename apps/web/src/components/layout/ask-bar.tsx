'use client';

import { ArrowUp, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useCreateConversation } from '@/lib/queries';
import { cn } from '@/lib/cn';

/**
 * The prominent "ask" field. Submitting starts a conversation and hands the
 * message to the chat page, which sends it and streams the reply.
 */
export function AskBar({
  size = 'md',
  placeholder,
  autoFocus,
}: {
  size?: 'md' | 'lg';
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState('');
  const router = useRouter();
  const create = useCreateConversation();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const message = text.trim();
    if (!message) return;
    const conversation = await create.mutateAsync();
    router.push(`/chat/${conversation.id}?send=${encodeURIComponent(message)}`);
  };

  return (
    <form onSubmit={submit} className="relative w-full" role="search">
      <Sparkles
        className={cn(
          'pointer-events-none absolute top-1/2 -translate-y-1/2 text-brand',
          size === 'lg' ? 'left-6 h-6 w-6' : 'left-4 h-5 w-5',
        )}
        aria-hidden
      />
      <label htmlFor={`ask-${size}`} className="sr-only">
        What would you like help with?
      </label>
      <input
        id={`ask-${size}`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        autoFocus={autoFocus}
        maxLength={4000}
        placeholder={placeholder ?? 'What would you like help with?'}
        className={cn(
          'w-full rounded-full bg-sunken text-ink placeholder:text-ink-faint transition-colors focus:bg-surface focus:outline-none focus:ring-2 focus:ring-ink/15',
          size === 'lg'
            ? 'h-18 pl-15 pr-20 text-lg shadow-[var(--shadow-pin)] focus:shadow-[var(--shadow-lift)] bg-surface'
            : 'h-12 pl-12 pr-14',
        )}
      />
      <button
        type="submit"
        disabled={!text.trim() || create.isPending}
        aria-label="Ask"
        className={cn(
          'absolute top-1/2 inline-flex -translate-y-1/2 items-center justify-center rounded-full bg-brand text-white transition-colors hover:bg-brand-strong disabled:bg-sunken-strong disabled:text-ink-faint',
          size === 'lg' ? 'right-3 h-12 w-12' : 'right-1.5 h-9 w-9',
        )}
      >
        <ArrowUp className={size === 'lg' ? 'h-6 w-6' : 'h-5 w-5'} />
      </button>
    </form>
  );
}
