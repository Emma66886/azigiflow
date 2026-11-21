'use client';

import type { ReactNode } from 'react';
import { MemberShell } from '@/components/layout/member-shell';
import { RequireRole } from '@/lib/auth';
import type { UserRole } from '@/lib/types';

const MEMBER_ROLES: UserRole[] = ['member'];

export default function MemberLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole roles={MEMBER_ROLES}>
      {(me) => <MemberShell me={me}>{children}</MemberShell>}
    </RequireRole>
  );
}
