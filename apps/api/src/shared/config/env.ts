import { z } from 'zod';

const flag = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

const integer = (fallback: number) => z.coerce.number().int().positive().default(fallback);

/** Model used when LLM_MODEL is left empty. */
const DEFAULT_MODELS = {
  scripted: 'scripted-planner-v1',
  anthropic: 'claude-opus-5-5',
  openai: 'gpt-6-luna',
} as const;

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('0.0.0.0'),
    PORT: integer(4000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    LOG_PRETTY: flag.default(false),

    DATABASE_URL: z.string().min(1),
    DATABASE_POOL_SIZE: integer(10),
    REDIS_URL: z.string().min(1),
    QUEUE_PREFIX: z.string().default('aggiflow'),

    WEB_ORIGIN: z.string().default('http://localhost:3000'),
    COOKIE_SECURE: flag.default(false),
    SESSION_TTL_HOURS: integer(12),
    RATE_LIMIT_PER_MINUTE: integer(300),
    AUTH_RATE_LIMIT_PER_MINUTE: integer(10),
    TURN_RATE_LIMIT_PER_MINUTE: integer(20),

    LLM_PROVIDER: z.enum(['scripted', 'anthropic', 'openai']).default('scripted'),
    ANTHROPIC_API_KEY: z.string().optional(),
    OPENAI_API_KEY: z.string().optional(),
    LLM_MODEL: z.string().optional(),
    LLM_EFFORT: z.enum(['low', 'medium', 'high']).default('medium'),
    LLM_TIMEOUT_MS: integer(45_000),
    LLM_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
    SCRIPTED_STREAM_DELAY_MS: z.coerce.number().int().min(0).default(18),

    CONTEXT_TOKEN_BUDGET: integer(2_500),
    CONTEXT_MAX_MESSAGES: integer(12),

    EMAIL_PROVIDER: z.enum(['smtp', 'console', 'memory']).default('console'),
    SMTP_URL: z.string().default('smtp://localhost:1025'),
    EMAIL_FROM: z.string().default('AggiFlow <reminders@aggiflow.local>'),
    CONCIERGE_INBOX: z.string().default('concierge-team@aggiflow.local'),
    WEB_APP_URL: z.string().default('http://localhost:3000'),

    SMS_WEBHOOK_SECRET: z.string().min(16),
    SMS_CALLBACK_URL: z.string().default('http://localhost:4000/v1/webhooks/sms'),

    JOB_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),
    JOB_BACKOFF_BASE_MS: integer(2_000),
    JOB_BACKOFF_MAX_MS: integer(60_000),
    OUTBOX_POLL_INTERVAL_MS: integer(1_000),
    WORKER_CONCURRENCY: integer(5),
    WORKER_METRICS_PORT: integer(9465),

    FAULT_INJECTION_ENABLED: flag.default(false),
  })
  .superRefine((env, ctx) => {
    if (env.LLM_PROVIDER === 'anthropic' && !env.ANTHROPIC_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['ANTHROPIC_API_KEY'],
        message: 'ANTHROPIC_API_KEY is required when LLM_PROVIDER=anthropic',
      });
    }
    if (env.LLM_PROVIDER === 'openai' && !env.OPENAI_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['OPENAI_API_KEY'],
        message: 'OPENAI_API_KEY is required when LLM_PROVIDER=openai',
      });
    }
  });

export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }

  const env = parsed.data;
  return {
    env: env.NODE_ENV,
    isProduction: env.NODE_ENV === 'production',
    log: { level: env.LOG_LEVEL, pretty: env.LOG_PRETTY },
    http: {
      host: env.HOST,
      port: env.PORT,
      webOrigins: env.WEB_ORIGIN.split(',').map((origin) => origin.trim()),
      cookieSecure: env.COOKIE_SECURE,
      rateLimitPerMinute: env.RATE_LIMIT_PER_MINUTE,
      authRateLimitPerMinute: env.AUTH_RATE_LIMIT_PER_MINUTE,
      turnRateLimitPerMinute: env.TURN_RATE_LIMIT_PER_MINUTE,
    },
    database: { url: env.DATABASE_URL, poolSize: env.DATABASE_POOL_SIZE },
    redis: { url: env.REDIS_URL, queuePrefix: env.QUEUE_PREFIX },
    session: { ttlHours: env.SESSION_TTL_HOURS },
    llm: {
      provider: env.LLM_PROVIDER,
      apiKey: env.LLM_PROVIDER === 'openai' ? env.OPENAI_API_KEY : env.ANTHROPIC_API_KEY,
      model: env.LLM_MODEL || DEFAULT_MODELS[env.LLM_PROVIDER],
      effort: env.LLM_EFFORT,
      timeoutMs: env.LLM_TIMEOUT_MS,
      maxAttempts: env.LLM_MAX_ATTEMPTS,
      scriptedDelayMs: env.SCRIPTED_STREAM_DELAY_MS,
    },
    context: { tokenBudget: env.CONTEXT_TOKEN_BUDGET, maxMessages: env.CONTEXT_MAX_MESSAGES },
    email: {
      provider: env.EMAIL_PROVIDER,
      smtpUrl: env.SMTP_URL,
      from: env.EMAIL_FROM,
      conciergeInbox: env.CONCIERGE_INBOX,
      webAppUrl: env.WEB_APP_URL,
    },
    sms: { webhookSecret: env.SMS_WEBHOOK_SECRET, callbackUrl: env.SMS_CALLBACK_URL },
    jobs: {
      maxAttempts: env.JOB_MAX_ATTEMPTS,
      backoffBaseMs: env.JOB_BACKOFF_BASE_MS,
      backoffMaxMs: env.JOB_BACKOFF_MAX_MS,
      outboxPollIntervalMs: env.OUTBOX_POLL_INTERVAL_MS,
      concurrency: env.WORKER_CONCURRENCY,
    },
    worker: { metricsPort: env.WORKER_METRICS_PORT },
    faultInjection: { enabled: env.FAULT_INJECTION_ENABLED },
  };
}

export type AppConfig = ReturnType<typeof loadConfig>;
