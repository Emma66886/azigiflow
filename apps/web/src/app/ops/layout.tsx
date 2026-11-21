'use client';

import { FlaskConical, Inbox, Layers, LayoutDashboard, ScrollText, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { DashboardShell, type NavItem } from '@/components/layout/dashboard-shell';
import { RequireRole } from '@/lib/auth';
import type { UserRole } from '@/lib/types';

const ADMIN_ROLES: UserRole[] = ['admin'];

const NAV: NavItem[] = [
  { href: '/ops', label: 'Overview', icon: LayoutDashboard, exact: true },
  { href: '/ops/jobs', label: 'Jobs', icon: Layers },
  { href: '/ops/audit', label: 'Audit log', icon: ScrollText },
  { href: '/ops/team', label: 'Team', icon: Users },
  { href: '/ops/evaluations', label: 'Evaluations', icon: FlaskConical },
];

const OTHER_CONSOLES: NavItem[] = [{ href: '/concierge', label: 'Concierge cases', icon: Inbox }];

export default function OpsLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole roles={ADMIN_ROLES}>
      {(me) => (
        <DashboardShell
          me={me}
          label="Operations"
          homeHref="/ops"
          nav={NAV}
          secondaryNav={OTHER_CONSOLES}
        >
          {children}
        </DashboardShell>
      )}
    </RequireRole>
  );
}
