'use client';

import { Compass, Search } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { ResourcePin } from '@/components/member/resource-pin';
import { EmptyState, Notice, Skeleton } from '@/components/ui/feedback';
import { Pills } from '@/components/ui/pills';
import { CATEGORIES } from '@/lib/categories';
import { useResources } from '@/lib/queries';
import type { GoalCategory } from '@/lib/types';

type Filter = 'all' | GoalCategory;

export default function DiscoverPage() {
  const [category, setCategory] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const deferred = useDeferredValue(search.trim());
  const resources = useResources({
    category: category === 'all' ? undefined : category,
    q: deferred || undefined,
  });

  const options: { value: Filter; label: string }[] = [
    { value: 'all', label: 'Everything' },
    ...(Object.entries(CATEGORIES) as [GoalCategory, (typeof CATEGORIES)[GoalCategory]][])
      .filter(([value]) => value !== 'other')
      .map(([value, style]) => ({ value, label: style.label })),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-semibold">Discover</h1>
          <p className="mt-1 text-ink-soft">
            Local services and programs that could help with your plans.
          </p>
        </div>
        <div className="relative w-full sm:w-80">
          <Search
            className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-faint"
            aria-hidden
          />
          <label htmlFor="discover-search" className="sr-only">
            Search listings
          </label>
          <input
            id="discover-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search, for example: rides"
            className="h-12 w-full rounded-full bg-sunken pl-12 pr-4 placeholder:text-ink-faint focus:bg-surface focus:outline-none focus:ring-2 focus:ring-ink/15"
          />
        </div>
      </div>

      <Pills label="Filter by area" options={options} value={category} onChange={setCategory} />

      {resources.data?.disclaimer && <Notice tone="warning">{resources.data.disclaimer}</Notice>}

      {resources.isLoading ? (
        <div className="masonry columns-1 sm:columns-2 lg:columns-3 xl:columns-4">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <Skeleton key={index} className={index % 3 ? 'h-72' : 'h-96'} />
          ))}
        </div>
      ) : (resources.data?.data ?? []).length === 0 ? (
        <EmptyState icon={<Compass className="h-6 w-6" />} title="No listings match">
          Try another word or area.
        </EmptyState>
      ) : (
        <div className="masonry columns-1 sm:columns-2 lg:columns-3 xl:columns-4">
          {resources.data!.data.map((resource) => (
            <ResourcePin key={resource.id} resource={resource} />
          ))}
        </div>
      )}
    </div>
  );
}
