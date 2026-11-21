import { Brand } from '@/components/brand';
import { ButtonLink } from '@/components/ui/button';

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 px-6 text-center">
      <Brand />
      <h1 className="font-display text-4xl font-semibold">We could not find that page</h1>
      <p className="max-w-md text-ink-soft">It may have moved, or the link may be incomplete.</p>
      <ButtonLink href="/">Go to the start</ButtonLink>
    </div>
  );
}
