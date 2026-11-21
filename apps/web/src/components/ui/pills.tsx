import { cn } from '@/lib/cn';

interface PillsProps<T extends string> {
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}

/** Horizontally scrolling filter chips, in the style of a board's category row. */
export function Pills<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: PillsProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn('-mx-1 flex gap-2 overflow-x-auto px-1 pb-1', className)}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-[0.93rem] font-semibold transition-colors',
              active ? 'bg-ink text-white' : 'bg-sunken text-ink hover:bg-sunken-strong',
            )}
          >
            {option.label}
            {option.count !== undefined && (
              <span className={cn('text-xs', active ? 'text-white/70' : 'text-ink-faint')}>
                {option.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
