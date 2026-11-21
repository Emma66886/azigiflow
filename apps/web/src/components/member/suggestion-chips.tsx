'use client';

import { useRouter } from 'next/navigation';
import { useCreateConversation } from '@/lib/queries';

export const STARTER_PROMPTS = [
  'Help me make my home safer',
  'I need to book a routine checkup',
  'I stopped driving and need rides to appointments',
  'I would like to meet new people nearby',
  'Can I talk to a person?',
];

export function SuggestionChips({ prompts = STARTER_PROMPTS }: { prompts?: string[] }) {
  const router = useRouter();
  const create = useCreateConversation();

  const start = async (prompt: string) => {
    const conversation = await create.mutateAsync();
    router.push(`/chat/${conversation.id}?send=${encodeURIComponent(prompt)}`);
  };

  return (
    <div className="flex flex-wrap gap-2">
      {prompts.map((prompt) => (
        <button
          key={prompt}
          type="button"
          disabled={create.isPending}
          onClick={() => start(prompt)}
          className="rounded-full border border-line bg-surface px-4 py-2.5 text-left text-[0.93rem] font-medium transition-colors hover:border-ink-faint hover:bg-sunken disabled:opacity-60"
        >
          {prompt}
        </button>
      ))}
    </div>
  );
}
