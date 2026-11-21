'use client';

import { ChevronDown, ChevronsUpDown, LogOut, MessagesSquare, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Avatar } from '@/components/ui/feedback';
import { useSession } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { humanize } from '@/lib/format';
import type { Me } from '@/lib/types';

/**
 * `header`: avatar button that opens downwards.
 * `sidebar`: foot of the desktop sidebar; only the avatar shows while the sidebar is a narrow rail.
 * `drawer`: foot of the mobile drawer, always showing the name.
 */
export type UserMenuVariant = 'header' | 'sidebar' | 'drawer';

export function UserMenu({ me, variant = 'header' }: { me: Me; variant?: UserMenuVariant }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const session = useSession();
  const router = useRouter();
  const inSidebar = variant !== 'header';

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (
        event instanceof KeyboardEvent
          ? event.key === 'Escape'
          : !ref.current?.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const signOut = async () => {
    await session.signOut();
    router.replace('/login');
  };

  return (
    <div ref={ref} className={cn('relative', inSidebar && 'w-full')}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={cn(
          'flex items-center transition-colors hover:bg-sunken',
          inSidebar ? 'w-full gap-3 rounded-2xl p-2 text-left' : 'gap-1.5 rounded-full p-1 pr-2',
          variant === 'sidebar' && 'justify-center xl:justify-start',
        )}
      >
        <Avatar name={me.user.display_name} />
        {inSidebar && (
          <span className={cn('min-w-0 flex-1', variant === 'sidebar' && 'hidden xl:block')}>
            <span className="block truncate font-semibold">{me.user.display_name}</span>
            <span className="block text-xs font-semibold uppercase tracking-wide text-ink-faint">
              {humanize(me.user.role)}
            </span>
          </span>
        )}
        {inSidebar ? (
          <ChevronsUpDown
            className={cn(
              'h-4 w-4 shrink-0 text-ink-soft',
              variant === 'sidebar' && 'hidden xl:block',
            )}
            aria-hidden
          />
        ) : (
          <ChevronDown className="h-4 w-4 text-ink-soft" aria-hidden />
        )}
        <span className="sr-only">Account menu</span>
      </button>

      {open && (
        <div
          role="menu"
          className={cn(
            'absolute z-50 w-64 animate-rise rounded-3xl bg-surface p-2 shadow-[var(--shadow-lift)]',
            inSidebar ? 'bottom-[calc(100%+0.5rem)] left-0' : 'right-0 top-[calc(100%+0.5rem)]',
          )}
        >
          <div className="px-3 py-2.5">
            <p className="font-semibold">{me.user.display_name}</p>
            <p className="truncate text-sm text-ink-soft">{me.user.email}</p>
            <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-ink-faint">
              {humanize(me.user.role)}
            </p>
          </div>
          <div className="my-1 h-px bg-line" />
          {me.user.role === 'member' && (
            <>
              <MenuLink
                href="/chat"
                icon={<MessagesSquare className="h-4 w-4" />}
                onSelect={() => setOpen(false)}
              >
                Conversations
              </MenuLink>
              <MenuLink
                href="/profile"
                icon={<UserRound className="h-4 w-4" />}
                onSelect={() => setOpen(false)}
              >
                Profile and privacy
              </MenuLink>
            </>
          )}
          <button
            role="menuitem"
            onClick={signOut}
            className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left font-medium hover:bg-sunken"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function MenuLink({
  href,
  icon,
  children,
  onSelect,
}: {
  href: string;
  icon: React.ReactNode;
  children: React.ReactNode;
  onSelect: () => void;
}) {
  return (
    <Link
      role="menuitem"
      href={href}
      onClick={onSelect}
      className="flex items-center gap-3 rounded-2xl px-3 py-2.5 font-medium hover:bg-sunken"
    >
      {icon}
      {children}
    </Link>
  );
}
