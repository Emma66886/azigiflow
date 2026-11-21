'use client';

import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/feedback';
import { Input } from '@/components/ui/field';
import { formatDateTime } from '@/lib/format';
import { useAuditEvents } from '@/lib/queries';

export default function AuditPage() {
  const [draft, setDraft] = useState({ action: '', resource_type: '', resource_id: '' });
  const [filters, setFilters] = useState(draft);
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const events = useAuditEvents(
    Object.fromEntries(
      Object.entries(filters).map(([key, value]) => [key, value.trim() || undefined]),
    ),
    cursor,
  );

  const apply = (event: FormEvent) => {
    event.preventDefault();
    setFilters(draft);
    setCursors([]);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-4xl font-semibold">Audit log</h1>
        <p className="mt-1 text-ink-soft">
          Sensitive actions, who took them, and the correlation id that ties them to request and job
          logs.
        </p>
      </div>

      <form onSubmit={apply} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
        {(
          [
            ['action', 'Action, for example case.assigned'],
            ['resource_type', 'Resource type'],
            ['resource_id', 'Resource id'],
          ] as const
        ).map(([field, placeholder]) => (
          <div key={field}>
            <label htmlFor={`audit-${field}`} className="sr-only">
              {placeholder}
            </label>
            <Input
              id={`audit-${field}`}
              placeholder={placeholder}
              value={draft[field]}
              onChange={(event) => setDraft({ ...draft, [field]: event.target.value })}
            />
          </div>
        ))}
        <Button type="submit" variant="secondary">
          Filter
        </Button>
      </form>

      {events.isLoading ? (
        <Skeleton className="h-80" />
      ) : (
        <div className="overflow-x-auto rounded-[1.25rem] bg-surface shadow-[var(--shadow-pin)]">
          <table className="w-full min-w-[820px] text-left text-sm">
            <caption className="sr-only">Audit events, newest first</caption>
            <thead className="border-b border-line text-ink-faint">
              <tr>
                <th className="px-5 py-3 font-semibold">When</th>
                <th className="px-3 py-3 font-semibold">Action</th>
                <th className="px-3 py-3 font-semibold">Actor</th>
                <th className="px-3 py-3 font-semibold">Resource</th>
                <th className="px-3 py-3 font-semibold">Details</th>
                <th className="px-5 py-3 font-semibold">Correlation id</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(events.data?.data ?? []).map((event) => (
                <tr key={event.id} className="align-top">
                  <td className="whitespace-nowrap px-5 py-3">
                    {formatDateTime(event.created_at)}
                  </td>
                  <td className="px-3 py-3 font-semibold">{event.action}</td>
                  <td className="px-3 py-3 text-ink-soft">
                    {event.actor_role}
                    {event.actor_id && (
                      <span className="block font-mono text-xs text-ink-faint">
                        {event.actor_id.slice(0, 8)}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {event.resource_type}
                    <span className="block font-mono text-xs text-ink-faint">
                      {event.resource_id.slice(0, 8)}
                    </span>
                  </td>
                  <td className="max-w-xs px-3 py-3 font-mono text-xs text-ink-soft">
                    {Object.keys(event.metadata).length > 0 ? JSON.stringify(event.metadata) : ''}
                  </td>
                  <td className="px-5 py-3 font-mono text-xs text-ink-faint">
                    {event.correlation_id ?? ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {(events.data?.data ?? []).length === 0 && (
            <p className="p-6 text-center text-ink-soft">No matching events.</p>
          )}
        </div>
      )}

      <div className="flex justify-between">
        <Button
          variant="ghost"
          disabled={cursors.length === 0}
          onClick={() => setCursors(cursors.slice(0, -1))}
        >
          Newer
        </Button>
        <Button
          variant="secondary"
          disabled={!events.data?.page.has_more}
          onClick={() =>
            events.data?.page.next_cursor && setCursors([...cursors, events.data.page.next_cursor])
          }
        >
          Older
        </Button>
      </div>
    </div>
  );
}
