import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from '@prometheus-io/client';

const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];
const LLM_BUCKETS = [0.25, 0.5, 1, 2, 4, 8, 15, 30, 60];

export type QueueDepthReader = () => Promise<Record<string, number>>;

export class Metrics {
  readonly registry = new Registry();

  readonly httpRequests = new Counter({
    name: 'aggiflow_http_requests_total',
    help: 'HTTP requests handled, by route and status code.',
    labelNames: ['method', 'route', 'status'] as const,
    registers: [this.registry],
  });

  readonly httpDuration = new Histogram({
    name: 'aggiflow_http_request_duration_seconds',
    help: 'HTTP request latency.',
    labelNames: ['method', 'route', 'status_class'] as const,
    buckets: LATENCY_BUCKETS,
    registers: [this.registry],
  });

  readonly llmRequests = new Counter({
    name: 'aggiflow_llm_requests_total',
    help: 'LLM provider calls, by provider, model and outcome.',
    labelNames: ['provider', 'model', 'outcome'] as const,
    registers: [this.registry],
  });

  readonly llmDuration = new Histogram({
    name: 'aggiflow_llm_request_duration_seconds',
    help: 'LLM provider call latency, including streaming.',
    labelNames: ['provider', 'model'] as const,
    buckets: LLM_BUCKETS,
    registers: [this.registry],
  });

  readonly llmTokens = new Counter({
    name: 'aggiflow_llm_tokens_total',
    help: 'Tokens consumed by LLM calls.',
    labelNames: ['provider', 'model', 'direction'] as const,
    registers: [this.registry],
  });

  readonly llmCost = new Counter({
    name: 'aggiflow_llm_estimated_cost_usd_total',
    help: 'Estimated LLM spend based on list prices.',
    labelNames: ['provider', 'model'] as const,
    registers: [this.registry],
  });

  readonly proposals = new Counter({
    name: 'aggiflow_ai_proposals_total',
    help: 'Structured proposals by validation outcome.',
    labelNames: ['outcome'] as const,
    registers: [this.registry],
  });

  readonly proposalItemsRejected = new Counter({
    name: 'aggiflow_ai_proposal_items_rejected_total',
    help: 'Individual proposal items rejected by policy, by rule.',
    labelNames: ['rule'] as const,
    registers: [this.registry],
  });

  readonly escalations = new Counter({
    name: 'aggiflow_concierge_cases_created_total',
    help: 'Concierge cases created, by reason and source.',
    labelNames: ['reason', 'source'] as const,
    registers: [this.registry],
  });

  readonly deliveries = new Counter({
    name: 'aggiflow_notification_deliveries_total',
    help: 'Notification delivery attempts, by channel and outcome.',
    labelNames: ['channel', 'outcome'] as const,
    registers: [this.registry],
  });

  readonly jobs = new Counter({
    name: 'aggiflow_jobs_total',
    help: 'Background job attempts, by event type and outcome.',
    labelNames: ['event_type', 'outcome'] as const,
    registers: [this.registry],
  });

  readonly queueDepth = new Gauge({
    name: 'aggiflow_queue_depth',
    help: 'Jobs in the event queue, by state.',
    labelNames: ['state'] as const,
    registers: [this.registry],
  });

  private queueDepthReader: QueueDepthReader | null = null;

  constructor(options: { collectRuntime?: boolean; service: string }) {
    this.registry.setDefaultLabels({ service: options.service });
    if (options.collectRuntime) collectDefaultMetrics({ register: this.registry });
  }

  watchQueueDepth(reader: QueueDepthReader) {
    this.queueDepthReader = reader;
  }

  async render(): Promise<string> {
    if (this.queueDepthReader) {
      try {
        const counts = await this.queueDepthReader();
        for (const [state, value] of Object.entries(counts)) this.queueDepth.set({ state }, value);
      } catch {
        // Queue depth is best effort; a Redis outage must not break scraping.
      }
    }
    return this.registry.metrics();
  }

  get contentType() {
    return this.registry.contentType;
  }
}
