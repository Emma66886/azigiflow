'use client';

import { useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { api, ApiError } from './api';
import { keys, useMe } from './queries';
import type { Me, UserRole } from './types';

export const HOME_FOR_ROLE: Record<UserRole, string> = {
  member: '/home',
  concierge: '/concierge',
  admin: '/ops',
};

export function useSession() {
  const client = useQueryClient();
  const me = useMe();
  const unauthenticated = me.error instanceof ApiError && me.error.status === 401;

  return {
    me: me.data ?? null,
    isLoading: me.isLoading,
    isSignedOut: unauthenticated,
    error: unauthenticated ? null : me.error,
    async signIn(email: string, password: string): Promise<Me> {
      await api('/v1/auth/login', { method: 'POST', body: { email, password } });
      client.clear();
      return client.fetchQuery({ queryKey: keys.me, queryFn: () => api<Me>('/v1/me') });
    },
    async register(body: {
      email: string;
      password: string;
      display_name: string;
      timezone: string;
    }) {
      await api('/v1/auth/register', { method: 'POST', body });
      client.clear();
      return client.fetchQuery({ queryKey: keys.me, queryFn: () => api<Me>('/v1/me') });
    },
    async signOut() {
      await api('/v1/auth/logout', { method: 'POST' }).catch(() => undefined);
      client.clear();
    },
  };
}

/**
 * Client-side guard. The API enforces every permission; this only keeps
 * people on the console that matches their role.
 */
export function RequireRole({
  roles,
  children,
}: {
  roles: UserRole[];
  children: (me: Me) => ReactNode;
}) {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const role = session.me?.user.role;

  useEffect(() => {
    if (session.isSignedOut) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    else if (role && !roles.includes(role)) router.replace(HOME_FOR_ROLE[role]);
  }, [session.isSignedOut, role, roles, router, pathname]);

  if (!session.me || !roles.includes(session.me.user.role)) {
    return (
      <div
        className="flex min-h-[60vh] items-center justify-center"
        role="status"
        aria-live="polite"
      >
        <span className="h-9 w-9 animate-spin rounded-full border-4 border-sunken-strong border-t-brand" />
        <span className="sr-only">Loading</span>
      </div>
    );
  }
  return <>{children(session.me)}</>;
}
