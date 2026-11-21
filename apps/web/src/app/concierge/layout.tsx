'use client';

import { Inbox, LayoutDashboard } from 'lucide-react';
import type { ReactNode } from 'react';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { RequireRole } from '@/lib/auth';
import type { UserRole } from '@/lib/types';

const STAFF_ROLES: UserRole[] = ['concierge', 'admin'];

export default function ConciergeLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole roles={STAFF_ROLES}>
      {(me) => (
        <DashboardShell
          me={me}
          label="Concierge"
          homeHref="/concierge"
          nav={[{ href: '/concierge', label: 'Cases', icon: Inbox }]}
          secondaryNav={
            me.user.role === 'admin'
              ? [{ href: '/ops', label: 'Operations', icon: LayoutDashboard }]
              : []
          }
        >
          {children}
        </DashboardShell>
      )}
    </RequireRole>
  );
}
