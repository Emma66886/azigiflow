'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Notice } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea, Toggle } from '@/components/ui/field';
import { ApiError } from '@/lib/api';
import { defaultReminderInput, toLocalInput } from '@/lib/format';
import { useCompleteTask, useMe, useScheduleReminder } from '@/lib/queries';
import type { NotificationChannel, Task } from '@/lib/types';

function useChannels() {
  const { data } = useMe();
  const profile = data?.profile;
  const channels: { value: NotificationChannel; label: string }[] = [];
  if (profile?.email_opt_in) channels.push({ value: 'email', label: 'Email' });
  if (profile?.sms_opt_in && profile.phone) channels.push({ value: 'sms', label: 'Text message' });
  return channels;
}

export function ReminderDialog({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const channels = useChannels();
  const schedule = useScheduleReminder();
  const [when, setWhen] = useState(defaultReminderInput);
  const [channel, setChannel] = useState<NotificationChannel>('email');
  const [note, setNote] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!task) return;
    await schedule.mutateAsync({
      task_id: task.id,
      channel,
      scheduled_at: new Date(when).toISOString(),
      note: note.trim() || null,
    });
    onClose();
  };

  const error = schedule.error instanceof ApiError ? schedule.error : null;

  return (
    <Dialog open={task !== null} onClose={onClose} title="Set a reminder" description={task?.title}>
      {channels.length === 0 ? (
        <Notice tone="warning" title="No reminder channel is turned on">
          Turn on email or text reminders in your profile first.
        </Notice>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="When">
            {(props) => (
              <Input
                type="datetime-local"
                required
                value={when}
                onChange={(event) => setWhen(event.target.value)}
                {...props}
              />
            )}
          </Field>
          <Field label="How should we remind you?">
            {(props) => (
              <Select
                value={channel}
                onChange={(event) => setChannel(event.target.value as NotificationChannel)}
                {...props}
              >
                {channels.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Note (optional)" hint="Included in the reminder">
            {(props) => (
              <Textarea
                value={note}
                maxLength={280}
                onChange={(event) => setNote(event.target.value)}
                {...props}
              />
            )}
          </Field>
          {error && <Notice tone="danger">{error.message}</Notice>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={schedule.isPending}>
              Set reminder
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

export function CompleteTaskDialog({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const channels = useChannels();
  const complete = useCompleteTask();
  const [followUp, setFollowUp] = useState(false);
  const [when, setWhen] = useState(() => {
    const date = new Date();
    date.setDate(date.getDate() + 7);
    date.setHours(9, 0, 0, 0);
    return toLocalInput(date);
  });
  const [channel, setChannel] = useState<NotificationChannel>('email');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!task) return;
    await complete.mutateAsync({
      id: task.id,
      followUp: followUp
        ? { channel, scheduled_at: new Date(when).toISOString(), note: null }
        : null,
    });
    setFollowUp(false);
    onClose();
  };

  const error = complete.error instanceof ApiError ? complete.error : null;

  return (
    <Dialog open={task !== null} onClose={onClose} title="Mark as done" description={task?.title}>
      <form onSubmit={submit} className="space-y-4">
        {channels.length > 0 && (
          <div className="rounded-2xl bg-sunken px-4">
            <Toggle
              checked={followUp}
              onChange={setFollowUp}
              label="Check in with me later"
              description="We will send a short follow-up so nothing slips."
            />
            {followUp && (
              <div className="grid gap-3 pb-4 sm:grid-cols-2">
                <Field label="When">
                  {(props) => (
                    <Input
                      type="datetime-local"
                      required
                      value={when}
                      onChange={(event) => setWhen(event.target.value)}
                      {...props}
                    />
                  )}
                </Field>
                <Field label="Channel">
                  {(props) => (
                    <Select
                      value={channel}
                      onChange={(event) => setChannel(event.target.value as NotificationChannel)}
                      {...props}
                    >
                      {channels.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              </div>
            )}
          </div>
        )}
        {error && <Notice tone="danger">{error.message}</Notice>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Not yet
          </Button>
          <Button type="submit" loading={complete.isPending}>
            Mark as done
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
