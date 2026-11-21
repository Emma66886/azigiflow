import { buildApp } from './app.js';
import { createInfrastructure, createModules } from './container.js';
import { loadConfig } from './shared/config/env.js';
import { createLogger } from './shared/observability/logger.js';

const config = loadConfig();
const logger = createLogger({ level: config.log.level, pretty: config.log.pretty, service: 'api' });
const infra = createInfrastructure(config, logger, 'api');
const modules = createModules(infra);
const app = await buildApp({ infra, modules });

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'api shutting down');
  await app.close();
  await infra.close();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

try {
  await app.listen({ host: config.http.host, port: config.http.port });
  logger.info({ llmProvider: infra.llm.name, faultInjection: infra.faults.enabled }, 'api ready');
} catch (error) {
  logger.fatal({ err: error }, 'api failed to start');
  await infra.close();
  process.exit(1);
}
