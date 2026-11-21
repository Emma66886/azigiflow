import type { ReactNode } from 'react';
import { Brand } from '@/components/brand';
import { CategoryCover } from '@/components/member/category-cover';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
      <div className="flex flex-col px-5 py-8 sm:px-10">
        <Brand />
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
          {children}
        </div>
      </div>
      <div className="relative hidden overflow-hidden bg-sunken lg:block" aria-hidden>
        <div className="masonry absolute inset-x-8 -top-12 columns-3 opacity-90">
          {(
            [
              'home_safety',
              'social_connection',
              'health_appointments',
              'daily_living',
              'technology',
              'transportation',
              'caregiving',
              'housing',
              'paperwork',
            ] as const
          ).map((category, index) => (
            <div key={category} className="pin overflow-hidden">
              <CategoryCover
                category={category}
                seed={`auth-${index * 7}`}
                height={index % 2 ? 'h-56' : 'h-40'}
              />
            </div>
          ))}
        </div>
        <div className="absolute inset-x-10 bottom-10 rounded-[2rem] bg-surface/95 p-7 shadow-[var(--shadow-lift)] backdrop-blur">
          <p className="font-display text-2xl font-semibold leading-snug">
            A plan you can follow, reminders when you want them, and a person when you need one.
          </p>
          <p className="mt-3 text-sm text-ink-soft">
            Every plan is checked before it is saved. Nothing is booked on your behalf.
          </p>
        </div>
      </div>
    </div>
  );
}
