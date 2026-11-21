'use client';

import { Menu, X, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Brand, BrandMark } from '@/components/brand';
import { IconButton } from '@/components/ui/button';
import { Drawer } from '@/components/ui/drawer';
import { cn } from '@/lib/cn';
import type { Me } from '@/lib/types';
import { UserMenu } from './user-menu';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
}

export interface DashboardShellProps {
  me: Me;
  /** Names the console in the sidebar, for example "Operations". */
  label?: string;
  homeHref: string;
  nav: NavItem[];
  /** Links to other consoles, shown under a divider. */
  secondaryNav?: NavItem[];
  /** Desktop bar above the content, such as the member ask bar. */
  topBar?: ReactNode;
  /** Small screens: these items as a bottom tab bar, instead of a slide-out menu. */
  mobileTabs?: NavItem[];
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * Sidebar layout shared by every dashboard. From `lg` the sidebar is a narrow
 * icon rail, widening to full labels from `xl` so content keeps its room on
 * laptop screens. Below `lg` it becomes a slide-out menu or a bottom tab bar.
 */
export function DashboardShell({
  me,
  label,
  homeHref,
  nav,
  secondaryNav = [],
  topBar,
  mobileTabs,
  footer,
  children,
}: DashboardShellProps) {
  const pathname = usePathname();
  // The menu belongs to the page it was opened on, so navigating closes it.
  const [menuOpenedOn, setMenuOpenedOn] = useState<string | null>(null);
  const menuOpen = menuOpenedOn === pathname;
  const closeMenu = () => setMenuOpenedOn(null);

  const isActive = (item: NavItem) =>
    item.exact
      ? pathname === item.href
      : pathname === item.href || pathname.startsWith(`${item.href}/`);

  return (
    <div className={cn('min-h-screen', mobileTabs && 'pb-20 lg:pb-0')}>
      <aside className="fixed inset-y-0 left-0 z-40 hidden border-r border-line bg-surface lg:block lg:w-22 xl:w-64">
        <Sidebar
          me={me}
          label={label}
          homeHref={homeHref}
          nav={nav}
          secondaryNav={secondaryNav}
          isActive={isActive}
          rail
        />
      </aside>

      <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-line/70 bg-canvas/90 px-4 backdrop-blur-md sm:px-6 lg:hidden">
        {!mobileTabs && (
          <IconButton label="Open menu" onClick={() => setMenuOpenedOn(pathname)} className="-ml-2">
            <Menu className="h-6 w-6" />
          </IconButton>
        )}
        <Brand href={homeHref} />
        <div className="ml-auto">
          <UserMenu me={me} />
        </div>
      </header>

      <div className="lg:pl-22 xl:pl-64">
        {topBar && (
          <div className="sticky top-0 z-30 hidden border-b border-line/70 bg-canvas/90 backdrop-blur-md lg:block">
            <div className="flex h-[4.5rem] max-w-[1400px] items-center px-6 lg:pl-10 lg:pr-8">
              {topBar}
            </div>
          </div>
        )}
        <main className="w-full max-w-[1400px] px-4 py-6 sm:px-6 sm:py-8 lg:pl-10 lg:pr-8">
          {children}
        </main>
        {footer}
      </div>

      {mobileTabs ? (
        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-40 grid border-t border-line bg-surface/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
          style={{ gridTemplateColumns: `repeat(${mobileTabs.length}, minmax(0, 1fr))` }}
        >
          {mobileTabs.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item) ? 'page' : undefined}
              className={cn(
                'flex flex-col items-center gap-1 py-2.5 text-[0.72rem] font-semibold',
                isActive(item) ? 'text-ink' : 'text-ink-faint',
              )}
            >
              <item.icon className="h-6 w-6" strokeWidth={isActive(item) ? 2.4 : 1.8} />
              {item.label}
            </Link>
          ))}
        </nav>
      ) : (
        <Drawer open={menuOpen} onClose={closeMenu} label={`${label ?? 'Main'} menu`}>
          <Sidebar
            me={me}
            label={label}
            homeHref={homeHref}
            nav={nav}
            secondaryNav={secondaryNav}
            isActive={isActive}
            onClose={closeMenu}
          />
        </Drawer>
      )}
    </div>
  );
}

interface SidebarProps {
  me: Me;
  label?: string;
  homeHref: string;
  nav: NavItem[];
  secondaryNav: NavItem[];
  isActive: (item: NavItem) => boolean;
  /** Narrow icon rail below `xl` (desktop sidebar only). */
  rail?: boolean;
  onClose?: () => void;
}

function Sidebar({
  me,
  label,
  homeHref,
  nav,
  secondaryNav,
  isActive,
  rail = false,
  onClose,
}: SidebarProps) {
  return (
    <div className={cn('flex h-full flex-col gap-6 py-5', rail ? 'px-3 xl:px-4' : 'px-4')}>
      <div
        className={cn(
          'flex items-center',
          rail ? 'justify-center xl:justify-start' : 'justify-between',
        )}
      >
        <Link
          href={homeHref}
          className="flex items-center gap-2.5 rounded-full pr-2"
          aria-label="AggiFlow home"
        >
          <BrandMark />
          <span
            className={cn(
              'font-display text-[1.35rem] font-semibold tracking-tight',
              rail && 'hidden xl:inline',
            )}
          >
            AggiFlow
          </span>
        </Link>
        {onClose && (
          <IconButton label="Close menu" onClick={onClose} className="-mr-2">
            <X className="h-5 w-5" />
          </IconButton>
        )}
      </div>

      <div className="flex flex-col gap-1">
        {label && (
          <p
            className={cn(
              'mb-2 px-3 text-xs font-bold uppercase tracking-[0.14em] text-ink-faint',
              rail && 'hidden xl:block',
            )}
          >
            {label}
          </p>
        )}
        <nav aria-label={label ?? 'Main'} className="flex flex-col gap-1">
          <NavLinks items={nav} isActive={isActive} rail={rail} />
        </nav>
      </div>

      {secondaryNav.length > 0 && (
        <>
          <div className="mx-3 h-px bg-line" />
          <nav aria-label="Other consoles" className="flex flex-col gap-1">
            <NavLinks items={secondaryNav} isActive={isActive} rail={rail} />
          </nav>
        </>
      )}

      <div className="mt-auto border-t border-line pt-4">
        <UserMenu me={me} variant={rail ? 'sidebar' : 'drawer'} />
      </div>
    </div>
  );
}

function NavLinks({
  items,
  isActive,
  rail,
}: {
  items: NavItem[];
  isActive: (item: NavItem) => boolean;
  rail: boolean;
}) {
  return items.map((item) => {
    const active = isActive(item);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? 'page' : undefined}
        title={rail ? item.label : undefined}
        className={cn(
          'flex items-center gap-3 rounded-2xl font-semibold transition-colors',
          rail ? 'h-12 justify-center xl:h-auto xl:justify-start xl:px-3 xl:py-2.5' : 'px-3 py-2.5',
          active ? 'bg-ink text-white' : 'text-ink-soft hover:bg-sunken hover:text-ink',
        )}
      >
        <item.icon className="h-5 w-5 shrink-0" strokeWidth={active ? 2.3 : 2} aria-hidden />
        <span className={cn(rail && 'sr-only xl:not-sr-only')}>{item.label}</span>
      </Link>
    );
  });
}
