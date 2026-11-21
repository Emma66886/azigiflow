import type { FastifyPluginAsync } from 'fastify';
import type { Metrics } from './metrics.js';

export interface HealthCheck {
  name: string;
  critical: boolean;
  check(): Promise<void>;
}

const CHECK_TIMEOUT_MS = 2_000;

async function runCheck(check: HealthCheck) {
  const started = Date.now();
  try {
    await Promise.race([
      check.check(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('timed out')), CHECK_TIMEOUT_MS),
      ),
    ]);
    return { name: check.name, status: 'up' as const, latency_ms: Date.now() - started };
  } catch (error) {
    return {
      name: check.name,
      status: 'down' as const,
      latency_ms: Date.now() - started,
      error: error instanceof Error ? error.message : 'unknown',
    };
  }
}

export const healthRoutes: FastifyPluginAsync<{ checks: HealthCheck[]; metrics: Metrics }> = async (
  app,
  { checks, metrics },
) => {
  app.get('/health/live', { schema: { hide: true }, config: { rateLimit: false } }, async () => ({
    status: 'ok',
  }));

  /** Ready when every critical dependency answers; non-critical failures report as degraded. */
  app.get(
    '/health/ready',
    { schema: { hide: true }, config: { rateLimit: false } },
    async (_request, reply) => {
      const results = await Promise.all(checks.map(runCheck));
      const criticalDown = results.some(
        (result, index) => result.status === 'down' && checks[index]!.critical,
      );
      const anyDown = results.some((result) => result.status === 'down');
      reply.status(criticalDown ? 503 : 200);
      return { status: criticalDown ? 'down' : anyDown ? 'degraded' : 'ok', checks: results };
    },
  );

  app.get(
    '/metrics',
    { schema: { hide: true }, config: { rateLimit: false } },
    async (_request, reply) => {
      reply.header('content-type', metrics.contentType);
      return metrics.render();
    },
  );
};
