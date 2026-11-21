export interface BackoffSettings {
  baseMs: number;
  maxMs: number;
}

/**
 * Exponential backoff with "equal jitter": half the window is fixed and half
 * is random. Retries spread out under load without collapsing to near-zero
 * delays the way full jitter can.
 */
export function jitteredBackoff(
  attemptsMade: number,
  settings: BackoffSettings,
  random: () => number = Math.random,
): number {
  const exponent = Math.max(0, attemptsMade - 1);
  const window = Math.min(settings.maxMs, settings.baseMs * 2 ** exponent);
  const half = window / 2;
  return Math.round(half + random() * half);
}
