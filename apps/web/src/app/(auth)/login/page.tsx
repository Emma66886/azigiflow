'use client';

import { HeartHandshake, Settings2, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/field';
import { ApiError } from '@/lib/api';
import { HOME_FOR_ROLE, useSession } from '@/lib/auth';

const DEMO_PASSWORD = 'aggiflow-demo-2026';

const DEMO_ACCOUNTS = [
  { email: 'rosa@example.com', name: 'Rosa Delgado', role: 'Member', icon: UserRound },
  { email: 'sam@example.com', name: 'Sam Rivera', role: 'Concierge', icon: HeartHandshake },
  { email: 'ops@example.com', name: 'Jordan Pike', role: 'Operator', icon: Settings2 },
];

function LoginForm() {
  const session = useSession();
  const router = useRouter();
  const next = useSearchParams().get('next');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  const signIn = async (address: string, secret: string) => {
    setError(null);
    setPending(address);
    try {
      const me = await session.signIn(address, secret);
      const home = HOME_FOR_ROLE[me.user.role];
      router.replace(next && next.startsWith(home) ? next : home);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Sign in failed. Please try again.');
      setPending(null);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void signIn(email, password);
  };

  return (
    <>
      <h1 className="font-display text-4xl font-semibold tracking-tight">Welcome back</h1>
      <p className="mt-2 text-ink-soft">Sign in to see your plans and anything waiting for you.</p>

      <form onSubmit={submit} className="mt-8 space-y-4">
        <Field label="Email">
          {(props) => (
            <Input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              {...props}
            />
          )}
        </Field>
        <Field label="Password">
          {(props) => (
            <Input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              {...props}
            />
          )}
        </Field>
        {error && <Notice tone="danger">{error}</Notice>}
        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={pending === email && email !== ''}
        >
          Sign in
        </Button>
      </form>

      <p className="mt-5 text-center text-ink-soft">
        New here?{' '}
        <Link
          href="/register"
          className="font-semibold text-ink underline decoration-2 underline-offset-4"
        >
          Create an account
        </Link>
      </p>

      <div className="mt-10">
        <div className="mb-3 flex items-center gap-3 text-sm font-semibold text-ink-faint">
          <span className="h-px flex-1 bg-line" />
          Or explore with a fictional demo account
          <span className="h-px flex-1 bg-line" />
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {DEMO_ACCOUNTS.map((account) => (
            <button
              key={account.email}
              type="button"
              onClick={() => signIn(account.email, DEMO_PASSWORD)}
              disabled={pending !== null}
              className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left transition-colors hover:border-ink-faint hover:bg-sunken disabled:opacity-60 sm:flex-col sm:items-start"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-sunken">
                <account.icon className="h-5 w-5" aria-hidden />
              </span>
              <span>
                <span className="block font-semibold">{account.role}</span>
                <span className="block text-sm text-ink-soft">{account.name}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
