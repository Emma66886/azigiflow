'use client';

import { LayoutGrid, Plus } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { GoalPin } from '@/components/member/goal-pin';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState, Notice, Skeleton } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { Pills } from '@/components/ui/pills';
import { ApiError } from '@/lib/api';
import { CATEGORIES } from '@/lib/categories';
import { useCreateGoal, useGoals, useTasks } from '@/lib/queries';
import { groupTasksByGoal } from '@/lib/grouping';
import type { GoalCategory, GoalStatus } from '@/lib/types';

type Filter = 'all' | GoalStatus;

export default function PlansPage() {
  const goals = useGoals();
  const tasks = useTasks();
  const [filter, setFilter] = useState<Filter>('active');
  const [creating, setCreating] = useState(false);

  const all = goals.data ?? [];
  const visible = filter === 'all' ? all : all.filter((goal) => goal.status === filter);
  const tasksByGoal = useMemo(() => groupTasksByGoal(tasks.data), [tasks.data]);

  const count = (status: GoalStatus) => all.filter((goal) => goal.status === status).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-semibold">Plans</h1>
          <p className="mt-1 text-ink-soft">Every goal on your board, with its steps.</p>
        </div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>
          Add a goal
        </Button>
      </div>

      <Pills
        label="Filter goals"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'active', label: 'Active', count: count('active') },
          { value: 'completed', label: 'Completed', count: count('completed') },
          { value: 'archived', label: 'Archived', count: count('archived') },
          { value: 'all', label: 'All', count: all.length },
        ]}
      />

      {goals.isLoading ? (
        <div className="masonry columns-1 sm:columns-2 lg:columns-3 xl:columns-4">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className={index % 2 ? 'h-80' : 'h-64'} />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState icon={<LayoutGrid className="h-6 w-6" />} title="Nothing here yet">
          {filter === 'active'
            ? 'Ask AggiFlow for help with something, or add a goal yourself.'
            : 'No goals with this status.'}
        </EmptyState>
      ) : (
        <div className="masonry columns-1 sm:columns-2 lg:columns-3 xl:columns-4">
          {visible.map((goal) => (
            <GoalPin key={goal.id} goal={goal} tasks={tasksByGoal.get(goal.id) ?? []} />
          ))}
        </div>
      )}

      <NewGoalDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function NewGoalDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateGoal();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<GoalCategory>('home_safety');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await create.mutateAsync({ title, description, category });
    setTitle('');
    setDescription('');
    onClose();
  };

  const error = create.error instanceof ApiError ? create.error : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a goal"
      description="Something you would like to get done."
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Goal" error={error?.fieldError('title')}>
          {(props) => (
            <Input
              required
              minLength={3}
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              {...props}
            />
          )}
        </Field>
        <Field label="Area">
          {(props) => (
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value as GoalCategory)}
              {...props}
            >
              {Object.entries(CATEGORIES).map(([value, style]) => (
                <option key={value} value={value}>
                  {style.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Details (optional)">
          {(props) => (
            <Textarea
              maxLength={600}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              {...props}
            />
          )}
        </Field>
        {error && error.details.length === 0 && <Notice tone="danger">{error.message}</Notice>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={create.isPending}>
            Add goal
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
