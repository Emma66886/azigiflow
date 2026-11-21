'use client';

import { UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Avatar, Badge, Notice, Skeleton } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/field';
import { ApiError } from '@/lib/api';
import { humanize } from '@/lib/format';
import { useMe, useStaff, useStaffMutations } from '@/lib/queries';

export default function TeamPage() {
  const { data: me } = useMe();
  const staff = useStaff();
  const { create, setStatus } = useStaffMutations();
  const [form, setForm] = useState({
    display_name: '',
    email: '',
    password: '',
    role: 'concierge' as 'concierge' | 'admin',
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await create.mutateAsync(form);
    setForm({ display_name: '', email: '', password: '', role: 'concierge' });
  };

  const createError = create.error instanceof ApiError ? create.error : null;

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <section className="space-y-4">
        <div>
          <h1 className="font-display text-4xl font-semibold">Team</h1>
          <p className="mt-1 text-ink-soft">
            Concierge and operator accounts. Deactivation ends their sessions immediately.
          </p>
        </div>
        {setStatus.error instanceof ApiError && (
          <Notice tone="danger">{setStatus.error.message}</Notice>
        )}
        {staff.isLoading ? (
          <Skeleton className="h-60" />
        ) : (
          // Cards stack on narrow columns and become a single row once the list itself is wide enough.
          <ul className="@container space-y-2">
            {(staff.data ?? []).map((user) => {
              const isSelf = user.id === me?.user.id;
              return (
                <li key={user.id} className="pin p-4 @lg:flex @lg:items-center @lg:gap-4">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar name={user.display_name} />
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{user.display_name}</p>
                      <p className="truncate text-sm text-ink-soft" title={user.email}>
                        {user.email}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-2 border-t border-line pt-3 @lg:mt-0 @lg:border-0 @lg:pt-0">
                    <Badge tone="neutral">{humanize(user.role)}</Badge>
                    <Badge tone={user.status === 'active' ? 'success' : 'danger'}>
                      {humanize(user.status)}
                    </Badge>
                    {isSelf ? (
                      <span className="ml-auto pr-1 text-sm font-semibold text-ink-faint @lg:ml-2 @lg:w-27 @lg:text-center">
                        You
                      </span>
                    ) : (
                      <Button
                        size="sm"
                        variant={user.status === 'active' ? 'danger' : 'secondary'}
                        className="ml-auto @lg:ml-2 @lg:w-27"
                        onClick={() =>
                          setStatus.mutate({
                            id: user.id,
                            status: user.status === 'active' ? 'deactivated' : 'active',
                          })
                        }
                      >
                        {user.status === 'active' ? 'Deactivate' : 'Reactivate'}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <form onSubmit={submit} className="pin h-fit space-y-4 p-6">
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold">
          <UserPlus className="h-5 w-5" /> Add a team member
        </h2>
        <Field label="Name" error={createError?.fieldError('display_name')}>
          {(props) => (
            <Input
              required
              value={form.display_name}
              onChange={(e) => setForm({ ...form, display_name: e.target.value })}
              {...props}
            />
          )}
        </Field>
        <Field label="Email" error={createError?.fieldError('email')}>
          {(props) => (
            <Input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              {...props}
            />
          )}
        </Field>
        <Field
          label="Temporary password"
          hint="At least 12 characters"
          error={createError?.fieldError('password')}
        >
          {(props) => (
            <Input
              type="password"
              required
              minLength={12}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              {...props}
            />
          )}
        </Field>
        <Field label="Role">
          {(props) => (
            <Select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as 'concierge' | 'admin' })}
              {...props}
            >
              <option value="concierge">Concierge</option>
              <option value="admin">Administrator</option>
            </Select>
          )}
        </Field>
        {createError && createError.details.length === 0 && (
          <Notice tone="danger">{createError.message}</Notice>
        )}
        {create.isSuccess && <Notice tone="success">Account created.</Notice>}
        <Button type="submit" className="w-full" loading={create.isPending}>
          Create account
        </Button>
      </form>
    </div>
  );
}
