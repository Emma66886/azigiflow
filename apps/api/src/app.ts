import { randomUUID } from 'node:crypto';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import {
  jsonSchemaTransform,
  jsonSchemaTransformObject,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Infrastructure, Modules } from './container.js';
import { turnRoutes } from './modules/ai-orchestrator/index.js';
import { auditRoutes } from './modules/audit/index.js';
import { authenticationPlugin, authRoutes } from './modules/auth/index.js';
import { conciergeRoutes } from './modules/concierge/index.js';
import { conversationsRoutes } from './modules/conversations/index.js';
import { goalsRoutes } from './modules/goals/index.js';
import { remindersRoutes, webhookRoutes } from './modules/notifications/index.js';
import { operationsRoutes } from './modules/operations/index.js';
import { privacyRoutes } from './modules/privacy/index.js';
import { profilesRoutes } from './modules/profiles/index.js';
import { resourcesRoutes } from './modules/resources/index.js';
import { tasksRoutes } from './modules/tasks/index.js';
import { usersRoutes } from './modules/users/index.js';
import { errorHandler } from './shared/errors/error-handler.js';
import { healthRoutes } from './shared/observability/health.routes.js';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;
/** Event streams stay open for minutes, so their duration would distort request latency. */
const UNMEASURED_ROUTES = new Set([
  '/metrics',
  '/health/live',
  '/health/ready',
  '/v1/concierge-cases/events',
  '/v1/concierge/events',
]);
/** Assistant turns wait on the model; the CRUD latency target excludes them. */
const MODEL_BOUND_ROUTE = '/v1/conversations/:id/messages';

export interface AppOptions {
  infra: Infrastructure;
  modules: Modules;
}

export async function buildApp({ infra, modules }: AppOptions): Promise<FastifyInstance> {
  const { config, metrics } = infra;

  const app = Fastify({
    loggerInstance: infra.logger as FastifyBaseLogger,
    trustProxy: true,
    bodyLimit: 64 * 1024,
    // Accept a caller-supplied correlation id when it is well formed, otherwise mint one.
    genReqId: (request) => {
      const supplied = request.headers['x-request-id'];
      return typeof supplied === 'string' && REQUEST_ID_PATTERN.test(supplied)
        ? supplied
        : randomUUID();
    },
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-site' },
  });
  await app.register(cors, {
    origin: config.http.webOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
    allowedHeaders: ['content-type', 'authorization', 'idempotency-key', 'x-request-id', 'accept'],
    exposedHeaders: ['x-request-id', 'idempotent-replayed'],
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    global: true,
    max: config.http.rateLimitPerMinute,
    timeWindow: '1 minute',
    redis: infra.redis,
    nameSpace: `${config.redis.queuePrefix}:rate-limit:`,
    skipOnError: true,
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      code: 'rate_limited',
      message: `Rate limit exceeded, retry in ${context.after}`,
    }),
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'AggiFlow API',
        version: '1.0.0',
        description:
          'Backend for an AI-assisted personal concierge. The model proposes plans; the service validates, authorises and persists them.',
      },
      servers: [{ url: '/', description: 'This server' }],
      components: {
        securitySchemes: {
          bearer: {
            type: 'http',
            scheme: 'bearer',
            description: 'Session token from /v1/auth/login',
          },
          sessionCookie: { type: 'apiKey', in: 'cookie', name: 'aggiflow_session' },
        },
      },
      security: [{ bearer: [] }, { sessionCookie: [] }],
    },
    transform: jsonSchemaTransform,
    transformObject: jsonSchemaTransformObject,
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  await app.register(errorHandler);
  await app.register(authenticationPlugin, { auth: modules.auth });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });
  app.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url ?? 'unmatched';
    if (UNMEASURED_ROUTES.has(route) || route.startsWith('/docs')) return;
    const status = reply.statusCode;
    metrics.httpRequests.inc({ method: request.method, route, status: String(status) });
    metrics.httpDuration.observe(
      { method: request.method, route, status_class: `${Math.floor(status / 100)}xx` },
      reply.elapsedTime / 1000,
    );
    if (!(request.method === 'POST' && route === MODEL_BOUND_ROUTE)) {
      modules.latency.record(reply.elapsedTime, status >= 500);
    }
  });

  await app.register(
    async (v1) => {
      await v1.register(authRoutes, {
        auth: modules.auth,
        secureCookies: config.http.cookieSecure,
        attemptsPerMinute: config.http.authRateLimitPerMinute,
      });
      await v1.register(profilesRoutes, { profiles: modules.profiles });
      await v1.register(privacyRoutes, { privacy: modules.privacy });
      await v1.register(conversationsRoutes, { conversations: modules.conversations });
      await v1.register(turnRoutes, {
        turns: modules.turns,
        turnsPerMinute: config.http.turnRateLimitPerMinute,
      });
      await v1.register(goalsRoutes, { goals: modules.goals, progress: modules.tasks });
      await v1.register(tasksRoutes, { tasks: modules.tasks });
      await v1.register(remindersRoutes, { reminders: modules.reminders });
      await v1.register(resourcesRoutes, { resources: modules.resources, goals: modules.goals });
      await v1.register(conciergeRoutes, {
        concierge: modules.concierge,
        changes: modules.caseChanges,
        users: modules.users,
      });
      await v1.register(auditRoutes, { audit: modules.audit });
      await v1.register(usersRoutes, { users: modules.users });
      await v1.register(operationsRoutes, { operations: modules.operations });
      await v1.register(webhookRoutes, {
        reminders: modules.reminders,
        smsWebhookSecret: config.sms.webhookSecret,
      });
    },
    { prefix: '/v1' },
  );

  await app.register(healthRoutes, {
    metrics,
    checks: [
      { name: 'database', critical: true, check: () => infra.database.ping() },
      { name: 'redis', critical: false, check: async () => void (await infra.redis.ping()) },
    ],
  });

  return app;
}
