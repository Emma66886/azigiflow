import { createServer } from 'node:http';
import { createInfrastructure, createModules } from './container.js';
import { loadConfig } from './shared/config/env.js';
import { createLogger } from './shared/observability/logger.js';
import { startWorkerRuntime } from './worker-runtime.js';

const config = loadConfig();
const logger = createLogger({
  level: config.log.level,
  pretty: config.log.pretty,
  service: 'worker',
});
const infra = createInfrastructure(config, logger, 'worker');
const modules = createModules(infra);
const runtime = startWorkerRuntime(infra, modules);

const metricsServer = createServer(async (request, response) => {
  if (request.url === '/metrics') {
    response.writeHead(200, { 'content-type': infra.metrics.contentType });
    response.end(await infra.metrics.render());
    return;
  }
  if (request.url === '/health') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ status: 'ok' }));
    return;
  }
  response.writeHead(404).end();
});

metricsServer.listen(config.worker.metricsPort, () => {
  logger.info(
    { metricsPort: config.worker.metricsPort, concurrency: config.jobs.concurrency },
    'worker started',
  );
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'worker shutting down');
  metricsServer.close();
  await runtime.stop();
  await infra.close();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
