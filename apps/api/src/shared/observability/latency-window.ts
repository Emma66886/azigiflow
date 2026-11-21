/**
 * Fixed-size ring buffer of recent request durations. Prometheus histograms
 * are the source of truth for alerting; this exists so the operator console
 * can show p50/p95 without a metrics backend in local demos.
 */
export class LatencyWindow {
  private readonly samples: number[];
  private cursor = 0;
  private filled = 0;
  private errors = 0;
  private total = 0;

  constructor(private readonly capacity = 2_000) {
    this.samples = new Array<number>(capacity).fill(0);
  }

  record(durationMs: number, isError: boolean) {
    this.samples[this.cursor] = durationMs;
    this.cursor = (this.cursor + 1) % this.capacity;
    this.filled = Math.min(this.filled + 1, this.capacity);
    this.total += 1;
    if (isError) this.errors += 1;
  }

  snapshot() {
    const sorted = this.samples.slice(0, this.filled).sort((a, b) => a - b);
    return {
      sample_size: this.filled,
      total_requests: this.total,
      error_rate: this.total === 0 ? 0 : this.errors / this.total,
      p50_ms: percentile(sorted, 0.5),
      p95_ms: percentile(sorted, 0.95),
    };
  }
}

export function percentile(sorted: number[], quantile: number): number | null {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.ceil(quantile * sorted.length) - 1);
  return Math.round(sorted[Math.max(0, index)]!);
}
