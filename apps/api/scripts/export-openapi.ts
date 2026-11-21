import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../src/app.js';
import { createInfrastructure, createModules } from '../src/container.js';
import { loadConfig } from '../src/shared/config/env.js';
import { createLogger } from '../src/shared/observability/logger.js';

/** Writes the OpenAPI document to docs/openapi.json without starting a server or touching data. */
const config = loadConfig({
  DATABASE_URL: 'postgres://unused:unused@localhost:5432/unused',
  REDIS_URL: 'redis://localhost:6379',
  SMS_WEBHOOK_SECRET: 'openapi-export-only',
  ...process.env,
  NODE_ENV: 'test',
});
const logger = createLogger({ level: 'silent', pretty: false, service: 'openapi' });
const infra = createInfrastructure(config, logger, 'openapi');
const app = await buildApp({ infra, modules: createModules(infra) });
await app.ready();

const target = fileURLToPath(new URL('../../../docs/openapi.json', import.meta.url));
writeFileSync(target, `${JSON.stringify(app.swagger(), null, 2)}\n`);
console.log(`OpenAPI document written to ${target}`);

await app.close();
infra.redis.disconnect();
await infra.close().catch(() => undefined);
process.exit(0);
