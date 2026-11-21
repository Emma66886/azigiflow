import { MapPin, Phone } from 'lucide-react';
import { Badge } from '@/components/ui/feedback';
import { categoryOf } from '@/lib/categories';
import { cn } from '@/lib/cn';
import type { Resource } from '@/lib/types';
import { CategoryCover } from './category-cover';

export function ResourcePin({
  resource,
  compact = false,
}: {
  resource: Resource;
  compact?: boolean;
}) {
  const style = categoryOf(resource.category);
  return (
    <article className="pin animate-rise overflow-hidden">
      {!compact && <CategoryCover category={resource.category} seed={resource.id} />}
      <div className={cn('space-y-3', compact ? 'p-4' : 'p-5')}>
        <div className="flex items-center justify-between gap-3">
          {compact && (
            <span
              className="text-xs font-bold uppercase tracking-[0.12em]"
              style={{ color: style.ink }}
            >
              {style.label}
            </span>
          )}
          <Badge tone="warning" className="whitespace-nowrap">
            Unverified listing
          </Badge>
        </div>
        <div>
          <h3 className="font-display text-lg font-semibold leading-snug">{resource.title}</h3>
          <p className="text-sm font-medium text-ink-soft">{resource.organization}</p>
        </div>
        <p className={cn('text-[0.95rem] text-ink-soft', compact && 'line-clamp-3')}>
          {resource.summary}
        </p>
        <div className="space-y-1.5 text-sm text-ink-soft">
          {resource.contact && (
            <p className="flex items-center gap-2">
              <Phone className="h-4 w-4" aria-hidden /> {resource.contact}
            </p>
          )}
          <p className="flex items-center gap-2">
            <MapPin className="h-4 w-4" aria-hidden /> {resource.region}
          </p>
        </div>
        {!compact && resource.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {resource.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-sunken px-2.5 py-1 text-xs font-medium text-ink-soft"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}
