'use client';

import { ArrowRight, Bell, HandHeart, ListChecks, ShieldCheck } from 'lucide-react';
import { Brand } from '@/components/brand';
import { CategoryCover } from '@/components/member/category-cover';
import { ButtonLink } from '@/components/ui/button';
import { HOME_FOR_ROLE, useSession } from '@/lib/auth';
import type { GoalCategory } from '@/lib/types';

const PREVIEW: { category: GoalCategory; title: string; steps: string[]; seed: string }[] = [
  {
    category: 'home_safety',
    title: 'Make the home safer',
    steps: ['Test the smoke alarms', 'Add night lights'],
    seed: 'p1',
  },
  {
    category: 'health_appointments',
    title: 'Book a routine checkup',
    steps: ['Find the clinic number'],
    seed: 'p22',
  },
  {
    category: 'social_connection',
    title: 'See friends more often',
    steps: ['Try the Thursday lunch club'],
    seed: 'p333',
  },
  {
    category: 'transportation',
    title: 'Find reliable rides',
    steps: ['List weekly trips', 'Save ride numbers'],
    seed: 'p4',
  },
  {
    category: 'technology',
    title: 'Video calls with family',
    steps: ['Practise one call'],
    seed: 'p55',
  },
  {
    category: 'paperwork',
    title: 'Get paperwork in order',
    steps: ['One folder for documents'],
    seed: 'p666',
  },
];

const STEPS = [
  {
    icon: ListChecks,
    title: 'Say what you want to get done',
    body: 'In your own words. AggiFlow suggests a short plan with steps you can do yourself.',
  },
  {
    icon: Bell,
    title: 'Keep track without the effort',
    body: 'Tick steps off as you go, and get a gentle reminder by email or text when you ask for one.',
  },
  {
    icon: HandHeart,
    title: 'Reach a person when it matters',
    body: 'Ask for help at any time and a concierge picks it up, with the context already in hand.',
  },
];

export default function LandingPage() {
  const session = useSession();
  const destination = session.me ? HOME_FOR_ROLE[session.me.user.role] : null;

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex h-20 max-w-[1300px] items-center justify-between px-5 sm:px-8">
        <Brand />
        <div className="flex items-center gap-2">
          {destination ? (
            <ButtonLink href={destination}>Open AggiFlow</ButtonLink>
          ) : (
            <>
              <ButtonLink href="/login" variant="ghost">
                Sign in
              </ButtonLink>
              <ButtonLink href="/register" className="hidden sm:inline-flex">
                Get started
              </ButtonLink>
            </>
          )}
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-[1300px] items-center gap-12 px-5 pb-20 pt-8 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:pt-14">
          <div className="max-w-xl">
            <p className="mb-5 inline-flex items-center gap-2 rounded-full bg-brand-soft px-3.5 py-1.5 text-sm font-semibold text-brand-strong">
              A personal concierge, one step at a time
            </p>
            <h1 className="font-display text-[clamp(2.6rem,6vw,4.4rem)] font-semibold leading-[1.02] tracking-tight">
              Small steps.
              <br />
              <span className="text-brand">Real help</span> when you need it.
            </h1>
            <p className="mt-6 text-lg leading-relaxed text-ink-soft">
              Tell AggiFlow what you would like to get done, from making the house safer to booking
              a checkup. You get a clear plan, reminders that arrive when you want them, and a
              person to call on for anything that needs one.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <ButtonLink
                href={destination ?? '/register'}
                size="lg"
                icon={<ArrowRight className="h-5 w-5" />}
              >
                {destination ? 'Continue' : 'Create your board'}
              </ButtonLink>
              {!destination && (
                <ButtonLink href="/login" size="lg" variant="outline">
                  Try a demo account
                </ButtonLink>
              )}
            </div>
          </div>

          <div className="relative" aria-hidden>
            <div className="masonry columns-2 sm:columns-3">
              {PREVIEW.map((item, index) => (
                <div
                  key={item.seed}
                  className="pin animate-rise overflow-hidden"
                  style={{ animationDelay: `${index * 70}ms` }}
                >
                  <CategoryCover category={item.category} seed={item.seed} />
                  <div className="p-4">
                    <p className="font-display text-[1.05rem] font-semibold leading-snug">
                      {item.title}
                    </p>
                    <ul className="mt-2 space-y-1">
                      {item.steps.map((step) => (
                        <li key={step} className="flex items-center gap-2 text-sm text-ink-soft">
                          <span className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-ink-faint" />
                          {step}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="border-y border-line bg-surface">
          <div className="mx-auto grid max-w-[1300px] gap-10 px-5 py-16 sm:px-8 md:grid-cols-3">
            {STEPS.map((step) => (
              <div key={step.title}>
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-sunken">
                  <step.icon className="h-6 w-6" aria-hidden />
                </span>
                <h2 className="mt-5 font-display text-2xl font-semibold">{step.title}</h2>
                <p className="mt-2 leading-relaxed text-ink-soft">{step.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-[1300px] px-5 py-16 sm:px-8">
          <div className="flex flex-col gap-6 rounded-[2rem] bg-ink p-8 text-white sm:p-12 md:flex-row md:items-center">
            <ShieldCheck className="h-12 w-12 shrink-0 text-[#f3b7ad]" aria-hidden />
            <div className="flex-1">
              <h2 className="font-display text-3xl font-semibold">Careful by design</h2>
              <p className="mt-3 max-w-3xl leading-relaxed text-white/80">
                The assistant only suggests. Every plan is checked before it is saved, nothing is
                booked or sent on your behalf, and questions about health, money or the law go to a
                person instead of a guess. You can see, correct or delete anything AggiFlow
                remembers about you.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-[1300px] px-5 pb-10 text-sm text-ink-faint sm:px-8">
        AggiFlow is a portfolio demonstration with fictional people and listings. It is not
        affiliated with any care provider. In an emergency, call your local emergency number.
      </footer>
    </div>
  );
}
