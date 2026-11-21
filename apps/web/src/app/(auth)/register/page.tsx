'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/field';
import { ApiError } from '@/lib/api';
import { useSession } from '@/lib/auth';

export default function RegisterPage() {
  const session = useSession();
  const router = useRouter();
  const [form, setForm] = useState({ display_name: '', email: '', password: '' });
  const [error, setError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);

  const update = (field: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [field]: event.target.value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await session.register({
        ...form,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      router.replace('/home');
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught
          : new ApiError(0, 'unknown', 'Something went wrong.', null),
      );
      setPending(false);
    }
  };

  return (
    <>
      <h1 className="font-display text-4xl font-semibold tracking-tight">Create your board</h1>
      <p className="mt-2 text-ink-soft">It takes a minute. You can change any of this later.</p>

      <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
        <Field label="Your name" error={error?.fieldError('display_name')}>
          {(props) => (
            <Input
              autoComplete="name"
              required
              value={form.display_name}
              onChange={update('display_name')}
              {...props}
            />
          )}
        </Field>
        <Field label="Email" error={error?.fieldError('email')}>
          {(props) => (
            <Input
              type="email"
              autoComplete="email"
              required
              value={form.email}
              onChange={update('email')}
              {...props}
            />
          )}
        </Field>
        <Field label="Password" hint="At least 12 characters" error={error?.fieldError('password')}>
          {(props) => (
            <Input
              type="password"
              autoComplete="new-password"
              minLength={12}
              required
              value={form.password}
              onChange={update('password')}
              {...props}
            />
          )}
        </Field>
        {error && error.details.length === 0 && <Notice tone="danger">{error.message}</Notice>}
        <Button type="submit" size="lg" className="w-full" loading={pending}>
          Create account
        </Button>
      </form>

      <p className="mt-5 text-center text-ink-soft">
        Already have an account?{' '}
        <Link
          href="/login"
          className="font-semibold text-ink underline decoration-2 underline-offset-4"
        >
          Sign in
        </Link>
      </p>
    </>
  );
}
