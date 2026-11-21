/** Environment for integration tests. Points at a dedicated database and Redis db index. */
export function testEnv(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    LOG_LEVEL: 'info',
    DATABASE_URL:
      process.env.TEST_DATABASE_URL ?? 'postgres://aggiflow:aggiflow@localhost:5432/aggiflow_test',
    DATABASE_POOL_SIZE: '5',
    REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1',
    QUEUE_PREFIX: 'aggiflow-test',
    SMS_WEBHOOK_SECRET: 'test-webhook-secret-value',
    LLM_PROVIDER: 'scripted',
    SCRIPTED_STREAM_DELAY_MS: '0',
    LLM_MAX_ATTEMPTS: '3',
    JOB_MAX_ATTEMPTS: '3',
    JOB_BACKOFF_BASE_MS: '40',
    JOB_BACKOFF_MAX_MS: '200',
    RATE_LIMIT_PER_MINUTE: '10000',
    AUTH_RATE_LIMIT_PER_MINUTE: '10000',
    TURN_RATE_LIMIT_PER_MINUTE: '10000',
    FAULT_INJECTION_ENABLED: 'true',
    ...overrides,
  };
}
