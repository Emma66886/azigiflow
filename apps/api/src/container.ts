import type { Queue } from 'bullmq';
import { createDatabase, type DatabaseHandle } from './infrastructure/database/client.js';
import { PgListener } from './infrastructure/database/listener.js';
import {
  ConsoleEmailSender,
  FaultInjectingEmailSender,
  InMemoryEmailSender,
  SmtpEmailSender,
  type EmailSender,
} from './infrastructure/email/email-sender.js';
import {
  disabledFaultInjector,
  RedisFaultInjector,
  type FaultInjector,
} from './infrastructure/faults/fault-injector.js';
import { AnthropicProvider } from './infrastructure/llm/anthropic-provider.js';
import { FaultInjectingLlmProvider } from './infrastructure/llm/fault-injecting-provider.js';
import { OpenAIProvider } from './infrastructure/llm/openai-provider.js';
import { ScriptedPlannerProvider } from './infrastructure/llm/scripted/scripted-provider.js';
import type { LlmProvider } from './infrastructure/llm/types.js';
import { createEventQueue, readQueueDepth } from './infrastructure/queue/event-queue.js';
import { Outbox } from './infrastructure/queue/outbox.js';
import { OutboxRepository } from './infrastructure/queue/outbox.repository.js';
import { createRedis, type Redis } from './infrastructure/redis.js';
import { Argon2PasswordHasher } from './infrastructure/security/password-hasher.js';
import {
  FaultInjectingSmsSender,
  SimulatedSmsSender,
  type SmsSender,
} from './infrastructure/sms/sms-sender.js';
import { AiRunsRepository, TurnService } from './modules/ai-orchestrator/index.js';
import { AuditLog } from './modules/audit/index.js';
import { AuthService, SessionsRepository } from './modules/auth/index.js';
import {
  CaseChangeFeed,
  ConciergeRepository,
  ConciergeService,
} from './modules/concierge/index.js';
import { ConversationsRepository, ConversationsService } from './modules/conversations/index.js';
import { GoalsRepository, GoalsService } from './modules/goals/index.js';
import {
  CaseNotifications,
  notificationHandlers,
  RemindersRepository,
  RemindersService,
} from './modules/notifications/index.js';
import { EvaluationsRepository, OperationsService } from './modules/operations/index.js';
import { PrivacyService } from './modules/privacy/index.js';
import { ProfilesRepository, ProfilesService } from './modules/profiles/index.js';
import { ResourcesService } from './modules/resources/index.js';
import { TasksRepository, TasksService } from './modules/tasks/index.js';
import { UsersRepository, UsersService } from './modules/users/index.js';
import type { AppConfig } from './shared/config/env.js';
import { LatencyWindow } from './shared/observability/latency-window.js';
import type { Logger } from './shared/observability/logger.js';
import { Metrics } from './shared/observability/metrics.js';

export interface Infrastructure {
  config: AppConfig;
  logger: Logger;
  database: DatabaseHandle;
  /** Dedicated LISTEN connection for live updates; opens on first use. */
  listener: PgListener;
  /** Fail-fast client for request-path features (rate limiting, fault injection). */
  redis: Redis;
  queue: Queue;
  metrics: Metrics;
  llm: LlmProvider;
  email: EmailSender;
  sms: SmsSender;
  faults: FaultInjector;
  close(): Promise<void>;
}

export type InfrastructureOverrides = Partial<
  Pick<Infrastructure, 'llm' | 'email' | 'sms' | 'faults'>
>;

function createLlm(config: AppConfig): LlmProvider {
  const { provider, apiKey, model, effort } = config.llm;
  switch (provider) {
    case 'anthropic':
      return new AnthropicProvider({ apiKey: apiKey!, model, effort });
    case 'openai':
      return new OpenAIProvider({ apiKey: apiKey!, model, effort });
    default:
      return new ScriptedPlannerProvider({ delayMs: config.llm.scriptedDelayMs });
  }
}

function createEmail(config: AppConfig, logger: Logger): EmailSender {
  switch (config.email.provider) {
    case 'smtp':
      return new SmtpEmailSender(config.email.smtpUrl, config.email.from);
    case 'memory':
      return new InMemoryEmailSender();
    default:
      return new ConsoleEmailSender(logger);
  }
}

/**
 * Builds the adapters around the domain: database, Redis, queue, model and
 * notification providers. Anything here can be swapped without touching a
 * module, which is how tests substitute in-memory senders.
 */
export function createInfrastructure(
  config: AppConfig,
  logger: Logger,
  service: string,
  overrides: InfrastructureOverrides = {},
): Infrastructure {
  const database = createDatabase(config.database.url, config.database.poolSize);
  const listener = new PgListener(config.database.url, logger);
  const redis = createRedis(config.redis.url, 'request');
  const queueConnection = createRedis(config.redis.url, 'queue');
  const queue = createEventQueue(queueConnection, config.redis.queuePrefix);
  const metrics = new Metrics({ service, collectRuntime: config.env !== 'test' });
  metrics.watchQueueDepth(() => readQueueDepth(queue));

  redis.on('error', (error) => logger.warn({ err: error }, 'redis connection error'));
  queueConnection.on('error', (error) => logger.warn({ err: error }, 'queue connection error'));

  const faults =
    overrides.faults ??
    (config.faultInjection.enabled
      ? new RedisFaultInjector(redis, config.redis.queuePrefix)
      : disabledFaultInjector);

  const baseLlm = overrides.llm ?? createLlm(config);
  const baseEmail = overrides.email ?? createEmail(config, logger);
  const baseSms =
    overrides.sms ??
    new SimulatedSmsSender(
      { callbackUrl: config.sms.callbackUrl, webhookSecret: config.sms.webhookSecret },
      logger,
    );

  return {
    config,
    logger,
    database,
    listener,
    redis,
    queue,
    metrics,
    faults,
    llm: faults.enabled ? new FaultInjectingLlmProvider(baseLlm, faults) : baseLlm,
    email: faults.enabled ? new FaultInjectingEmailSender(baseEmail, faults) : baseEmail,
    sms: faults.enabled ? new FaultInjectingSmsSender(baseSms, faults) : baseSms,
    async close() {
      await queue.close();
      await Promise.allSettled([redis.quit(), queueConnection.quit(), listener.close()]);
      await database.close();
    },
  };
}

/** Composition root: wires every module to its dependencies. */
export function createModules(infra: Infrastructure) {
  const { config, metrics, logger } = infra;
  const { db } = infra.database;

  const audit = new AuditLog(db);
  const outbox = new Outbox(config.jobs.maxAttempts);
  const outboxRepository = new OutboxRepository(db);
  const hasher = new Argon2PasswordHasher();
  const latency = new LatencyWindow();

  const users = new UsersService(db, new UsersRepository(db), hasher, audit);
  const profiles = new ProfilesService(db, new ProfilesRepository(db), users, audit);
  const auth = new AuthService(
    db,
    users,
    profiles,
    new SessionsRepository(db),
    hasher,
    audit,
    config.session.ttlHours,
  );
  const conversations = new ConversationsService(db, new ConversationsRepository(db), audit);
  const goals = new GoalsService(db, new GoalsRepository(db));
  const tasks = new TasksService(db, new TasksRepository(db), goals, profiles, outbox, audit);
  const resources = new ResourcesService(db);
  const caseChanges = new CaseChangeFeed(infra.listener);
  const concierge = new ConciergeService(
    db,
    new ConciergeRepository(db),
    conversations,
    profiles,
    users,
    outbox,
    audit,
    metrics,
    caseChanges,
  );
  const reminders = new RemindersService(
    db,
    new RemindersRepository(db),
    tasks,
    profiles,
    outbox,
    audit,
    { email: infra.email, sms: infra.sms },
    metrics,
    config.email.webAppUrl,
  );
  const caseNotifications = new CaseNotifications(
    concierge,
    profiles,
    users,
    infra.email,
    metrics,
    { conciergeInbox: config.email.conciergeInbox, appUrl: config.email.webAppUrl },
  );

  const aiRuns = new AiRunsRepository(db);
  const turns = new TurnService({
    db,
    llm: infra.llm,
    aiRuns,
    conversations,
    profiles,
    goals,
    tasks,
    concierge,
    resources,
    audit,
    metrics,
    logger,
    settings: {
      timeoutMs: config.llm.timeoutMs,
      maxAttempts: config.llm.maxAttempts,
      tokenBudget: config.context.tokenBudget,
      maxMessages: config.context.maxMessages,
    },
  });

  const evaluations = new EvaluationsRepository(db);
  const operations = new OperationsService({
    db,
    outbox: outboxRepository,
    aiRuns,
    concierge,
    reminders,
    evaluations,
    faults: infra.faults,
    audit,
    latency,
    queueDepth: () => readQueueDepth(infra.queue),
  });
  const privacy = new PrivacyService({
    db,
    profiles,
    conversations,
    goals,
    tasks,
    concierge,
    reminders,
    audit,
  });

  return {
    audit,
    auth,
    users,
    profiles,
    conversations,
    goals,
    tasks,
    resources,
    concierge,
    caseChanges,
    reminders,
    turns,
    operations,
    privacy,
    evaluations,
    outboxRepository,
    latency,
    eventHandlers: notificationHandlers(reminders, caseNotifications),
  };
}

export type Modules = ReturnType<typeof createModules>;
