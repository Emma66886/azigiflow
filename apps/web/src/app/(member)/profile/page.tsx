'use client';

import { Download, Pencil, Sparkles, Trash2, UserRound } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button, IconButton } from '@/components/ui/button';
import { Badge, Notice } from '@/components/ui/feedback';
import { Field, Input, Select, Toggle } from '@/components/ui/field';
import { API_URL, ApiError } from '@/lib/api';
import { humanize } from '@/lib/format';
import { useFactMutations, useFacts, useMe, useUpdateProfile } from '@/lib/queries';
import type { Me, ProfileFact } from '@/lib/types';

const FACT_KEYS = [
  'preferred_name',
  'living_situation',
  'household',
  'transport_access',
  'neighborhood',
  'schedule_preference',
  'communication_preference',
  'interests',
];

export default function ProfilePage() {
  const { data: me } = useMe();
  if (!me?.profile) return null;
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="font-display text-4xl font-semibold">Profile and privacy</h1>
        <p className="mt-1 text-ink-soft">
          Control how AggiFlow contacts you and what it remembers.
        </p>
      </div>
      <DetailsCard me={me} />
      <ConsentCard me={me} />
      <MemoryCard enabled={me.profile.personalization_opt_in} />
      <section className="pin flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display text-xl font-semibold">Your data</h2>
          <p className="text-ink-soft">
            Download everything AggiFlow holds about you, as a JSON file.
          </p>
        </div>
        <a
          href={`${API_URL}/v1/me/export`}
          className="inline-flex h-11 items-center gap-2 rounded-full bg-sunken px-5 font-semibold hover:bg-sunken-strong"
        >
          <Download className="h-4 w-4" /> Download my data
        </a>
      </section>
    </div>
  );
}

function DetailsCard({ me }: { me: Me }) {
  const update = useUpdateProfile();
  const [name, setName] = useState(me.user.display_name);
  const [timezone, setTimezone] = useState(me.profile!.timezone);
  const [phone, setPhone] = useState(me.profile!.phone ?? '');
  const zones =
    typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [timezone];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    update.mutate({ display_name: name, timezone, phone: phone.trim() || null });
  };
  const error = update.error instanceof ApiError ? update.error : null;

  return (
    <form onSubmit={submit} className="pin space-y-4 p-6">
      <h2 className="flex items-center gap-2 font-display text-xl font-semibold">
        <UserRound className="h-5 w-5" /> Your details
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" error={error?.fieldError('display_name')}>
          {(props) => (
            <Input value={name} onChange={(e) => setName(e.target.value)} required {...props} />
          )}
        </Field>
        <Field label="Email">
          {(props) => <Input value={me.user.email} disabled {...props} />}
        </Field>
        <Field label="Time zone" error={error?.fieldError('timezone')}>
          {(props) => (
            <Select value={timezone} onChange={(e) => setTimezone(e.target.value)} {...props}>
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replaceAll('_', ' ')}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="Mobile number"
          hint="Needed for text reminders"
          error={error?.fieldError('phone')}
        >
          {(props) => (
            <Input
              type="tel"
              placeholder="+15551234567"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              {...props}
            />
          )}
        </Field>
      </div>
      {error && error.details.length === 0 && <Notice tone="danger">{error.message}</Notice>}
      {update.isSuccess && <Notice tone="success">Saved.</Notice>}
      <div className="flex justify-end">
        <Button type="submit" loading={update.isPending}>
          Save details
        </Button>
      </div>
    </form>
  );
}

function ConsentCard({ me }: { me: Me }) {
  const update = useUpdateProfile();
  const profile = me.profile!;
  const error = update.error instanceof ApiError ? update.error : null;
  const set = (field: string) => (value: boolean) => update.mutate({ [field]: value });

  return (
    <section className="pin p-6">
      <h2 className="font-display text-xl font-semibold">How we contact you</h2>
      <div className="mt-2 divide-y divide-line">
        <Toggle
          label="Email reminders and updates"
          description="Reminders you set and replies from your concierge."
          checked={profile.email_opt_in}
          onChange={set('email_opt_in')}
          disabled={update.isPending}
        />
        <Toggle
          label="Text message reminders"
          description={
            profile.phone ? `Sent to ${profile.phone}.` : 'Add a mobile number above first.'
          }
          checked={profile.sms_opt_in}
          onChange={set('sms_opt_in')}
          disabled={update.isPending || !profile.phone}
        />
        <Toggle
          label="Personalise with details I share"
          description="Lets AggiFlow remember things like who you live with. Turning this off also deletes what it learned on its own."
          checked={profile.personalization_opt_in}
          onChange={set('personalization_opt_in')}
          disabled={update.isPending}
        />
      </div>
      {error && <Notice tone="danger">{error.message}</Notice>}
    </section>
  );
}

function MemoryCard({ enabled }: { enabled: boolean }) {
  const facts = useFacts();
  const { add, correct, remove } = useFactMutations();
  const [editing, setEditing] = useState<ProfileFact | null>(null);
  const [value, setValue] = useState('');
  const [newKey, setNewKey] = useState(FACT_KEYS[0]!);
  const [newValue, setNewValue] = useState('');

  return (
    <section className="pin space-y-4 p-6">
      <div>
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold">
          <Sparkles className="h-5 w-5" /> What AggiFlow remembers
        </h2>
        <p className="text-ink-soft">
          Only everyday details, never health, money or account information. Correct or delete
          anything here.
        </p>
      </div>
      {!enabled && <Notice tone="info">Personalisation is off, so none of this is used.</Notice>}

      {(facts.data ?? []).length === 0 ? (
        <p className="text-ink-soft">Nothing remembered yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {facts.data!.map((fact) => (
            <li key={fact.id} className="flex items-center gap-3 py-3">
              {editing?.id === fact.id ? (
                <form
                  className="flex flex-1 gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    correct.mutate({ id: fact.id, value }, { onSuccess: () => setEditing(null) });
                  }}
                >
                  <label htmlFor={`fact-${fact.id}`} className="sr-only">
                    {humanize(fact.key)}
                  </label>
                  <Input
                    id={`fact-${fact.id}`}
                    value={value}
                    maxLength={200}
                    onChange={(e) => setValue(e.target.value)}
                    autoFocus
                  />
                  <Button type="submit" size="sm" loading={correct.isPending}>
                    Save
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                </form>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink-soft">{humanize(fact.key)}</p>
                    <p className="font-medium">{fact.value}</p>
                  </div>
                  <Badge tone={fact.source === 'assistant' ? 'neutral' : 'info'}>
                    {fact.source === 'assistant' ? 'Learned from chat' : 'Added by you'}
                  </Badge>
                  <IconButton
                    label={`Edit ${humanize(fact.key)}`}
                    onClick={() => {
                      setEditing(fact);
                      setValue(fact.value);
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </IconButton>
                  <IconButton
                    label={`Delete ${humanize(fact.key)}`}
                    onClick={() => remove.mutate(fact.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </IconButton>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <form
        className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (!newValue.trim()) return;
          add.mutate({ key: newKey, value: newValue.trim() }, { onSuccess: () => setNewValue('') });
        }}
      >
        <label htmlFor="new-fact-key" className="sr-only">
          Detail
        </label>
        <Select
          id="new-fact-key"
          value={newKey}
          onChange={(e) => setNewKey(e.target.value)}
          className="sm:w-56"
        >
          {FACT_KEYS.map((key) => (
            <option key={key} value={key}>
              {humanize(key)}
            </option>
          ))}
        </Select>
        <label htmlFor="new-fact-value" className="sr-only">
          Value
        </label>
        <Input
          id="new-fact-value"
          placeholder="For example: mornings work best"
          value={newValue}
          maxLength={200}
          onChange={(e) => setNewValue(e.target.value)}
        />
        <Button type="submit" variant="secondary" loading={add.isPending}>
          Add
        </Button>
      </form>
    </section>
  );
}
