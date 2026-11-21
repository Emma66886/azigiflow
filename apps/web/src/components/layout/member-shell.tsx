'use client';

import { CheckSquare, Compass, House, LayoutGrid, LifeBuoy, MessagesSquare } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Me } from '@/lib/types';
import { AskBar } from './ask-bar';
import { DashboardShell, type NavItem } from './dashboard-shell';

const HOME: NavItem = { href: '/home', label: 'Home', icon: House };
const PLANS: NavItem = { href: '/plans', label: 'Plans', icon: LayoutGrid };
const TASKS: NavItem = { href: '/tasks', label: 'Tasks', icon: CheckSquare };
const CONVERSATIONS: NavItem = { href: '/chat', label: 'Conversations', icon: MessagesSquare };
const DISCOVER: NavItem = { href: '/discover', label: 'Discover', icon: Compass };
const HELP: NavItem = { href: '/help', label: 'Help', icon: LifeBuoy };

export function MemberShell({ me, children }: { me: Me; children: ReactNode }) {
  return (
    <DashboardShell
      me={me}
      homeHref="/home"
      nav={[HOME, CONVERSATIONS, PLANS, TASKS, DISCOVER, HELP]}
      mobileTabs={[HOME, PLANS, TASKS, DISCOVER, HELP]}
      topBar={<AskBar placeholder="Ask AggiFlow to help with something" />}
      footer={
        <footer className="hidden w-full max-w-[1400px] px-6 pb-8 pt-4 text-sm text-ink-faint lg:block lg:pl-10 lg:pr-8">
          AggiFlow is a portfolio demonstration. People, places and listings are fictional. It does
          not give medical, legal or financial advice. In an emergency, call your local emergency
          number.
        </footer>
      }
    >
      {children}
    </DashboardShell>
  );
}
