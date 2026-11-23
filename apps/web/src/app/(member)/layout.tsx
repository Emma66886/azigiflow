'use client';

import type { ReactNode } from 'react';
import { MemberShell } from '@/components/layout/member-shell';
import { RequireRole } from '@/lib/auth';
import { LiveUpdates } from '@/lib/live';
import { keys } from '@/lib/queries';
import type { UserRole } from '@/lib/types';

const MEMBER_ROLES: UserRole[] = ['member'];

export default function MemberLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole roles={MEMBER_ROLES}>
      {(me) => (
        <MemberShell me={me}>
          <LiveUpdates path="/v1/concierge-cases/events" scope={keys.helpRequests} />
          {children}
        </MemberShell>
      )}
    </RequireRole>
  );
}
