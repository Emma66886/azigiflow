import Link from 'next/link';
import { cn } from '@/lib/cn';

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={cn('h-9 w-9', className)} aria-hidden>
      <circle cx="20" cy="20" r="20" fill="var(--color-brand)" />
      <path
        d="M11 25.5c2.6-5.8 6-8.7 10.2-8.7 3.1 0 5 1.8 5 4.4 0 3.2-2.7 5.3-6.3 5.3-2.3 0-3.9-1-3.9-2.8 0-2.6 3.6-4.2 10.9-4.9"
        fill="none"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="29.5" cy="14" r="2" fill="#fff" />
    </svg>
  );
}

export function Brand({ href = '/', className }: { href?: string; className?: string }) {
  return (
    <Link
      href={href}
      className={cn('inline-flex items-center gap-2.5 rounded-full pr-2', className)}
    >
      <BrandMark />
      <span className="font-display text-[1.35rem] font-semibold tracking-tight">AggiFlow</span>
    </Link>
  );
}
