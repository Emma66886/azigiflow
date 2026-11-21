import { categoryOf } from '@/lib/categories';
import { cn } from '@/lib/cn';
import type { GoalCategory } from '@/lib/types';

const HEIGHTS = ['h-28', 'h-36', 'h-44', 'h-32'];

function hash(value: string) {
  let result = 0;
  for (let index = 0; index < value.length; index += 1)
    result = (result * 31 + value.charCodeAt(index)) >>> 0;
  return result;
}

/**
 * A generated cover for a card: category colour with a few soft shapes placed
 * deterministically from the seed, so each card looks distinct but stable and
 * the board gets the varied rhythm of a masonry wall.
 */
export function CategoryCover({
  category,
  seed,
  className,
  showLabel = true,
  height,
}: {
  category: GoalCategory;
  seed: string;
  className?: string;
  showLabel?: boolean;
  height?: string;
}) {
  const style = categoryOf(category);
  const Icon = style.icon;
  const h = hash(seed);
  const x = 55 + (h % 40);
  const y = 10 + ((h >> 5) % 60);
  const r = 34 + ((h >> 9) % 26);
  const ringX = 72 + ((h >> 13) % 24);

  return (
    <div
      className={cn('relative overflow-hidden', height ?? HEIGHTS[h % HEIGHTS.length], className)}
      style={{ background: style.tint, color: style.ink }}
    >
      <svg
        className="absolute inset-0 h-full w-full"
        preserveAspectRatio="none"
        viewBox="0 0 100 100"
        aria-hidden
      >
        <circle cx={x} cy={y} r={r} fill={style.shape} />
        <circle cx={ringX} cy={100} r={16} fill="none" stroke={style.shape} strokeWidth={5} />
      </svg>
      {showLabel && (
        <div className="relative flex h-full flex-col justify-between p-5">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-white/70 backdrop-blur-sm">
            <Icon className="h-6 w-6" aria-hidden />
          </span>
          <span className="text-xs font-bold uppercase tracking-[0.12em]">{style.label}</span>
        </div>
      )}
    </div>
  );
}
