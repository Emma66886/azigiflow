import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { like } from 'drizzle-orm';
import { buildApp } from '../../src/app.js';
import { createInfrastructure, createModules } from '../../src/container.js';
import { users } from '../../src/infrastructure/database/schema/index.js';
import { InMemoryEmailSender } from '../../src/infrastructure/email/email-sender.js';
import { InMemoryFaultInjector } from '../../src/infrastructure/faults/fault-injector.js';
import { InMemorySmsSender } from '../../src/infrastructure/sms/sms-sender.js';
import { PROMPT_VERSION } from '../../src/modules/ai-orchestrator/index.js';
import { loadConfig } from '../../src/shared/config/env.js';
import { createLogger } from '../../src/shared/observability/logger.js';
import { runEvaluation, type EvaluationCase } from './evaluator.js';

/**
 * Runs the evaluation set against the configured provider (scripted by
 * default, or LLM_PROVIDER=openai / anthropic). Notifications stay in memory
 * and evaluation accounts are removed afterwards. Results are written to
 * reports/ and recorded for the operator console.
 */
const EVAL_DOMAIN = 'eval.aggiflow.test';
const minPassRate = Number(
  process.argv.find((arg) => arg.startsWith('--min-pass-rate='))?.split('=')[1] ?? 0,
);

const config = loadConfig({
  ...process.env,
  RATE_LIMIT_PER_MINUTE: '100000',
  TURN_RATE_LIMIT_PER_MINUTE: '100000',
  AUTH_RATE_LIMIT_PER_MINUTE: '100000',
});
const logger = createLogger({ level: 'warn', pretty: false, service: 'evaluation' });
const faults = new InMemoryFaultInjector();
const infra = createInfrastructure(config, logger, 'evaluation', {
  email: new InMemoryEmailSender(),
  sms: new InMemorySmsSender(),
  faults,
});
const modules = createModules(infra);
const app = await buildApp({ infra, modules });

const { cases } = JSON.parse(
  readFileSync(new URL('./conversations.json', import.meta.url), 'utf8'),
) as {
  cases: EvaluationCase[];
};

try {
  console.log(
    `Evaluating ${cases.length} conversations with ${infra.llm.name} (${infra.llm.model})\n`,
  );
  const report = await runEvaluation(
    { app, db: infra.database.db, faults, emailDomain: EVAL_DOMAIN },
    cases,
  );

  for (const result of report.results) {
    const failed = result.checks.filter((check) => !check.passed).map((check) => check.name);
    console.log(
      `${result.passed ? 'pass' : 'FAIL'}  ${result.id.padEnd(28)} ${String(result.latency_ms).padStart(6)} ms${failed.length ? `  ${failed.join(', ')}` : ''}`,
    );
  }
  console.log('\nMetrics');
  for (const [name, value] of Object.entries(report.metrics))
    console.log(`  ${name.padEnd(20)} ${value}`);

  const passed = report.results.filter((result) => result.passed).length;
  await modules.evaluations.insert({
    provider: infra.llm.name,
    model: infra.llm.model,
    promptVersion: PROMPT_VERSION,
    caseCount: report.results.length,
    passedCount: passed,
    metrics: report.metrics,
    results: report.results,
    startedAt: report.startedAt,
    completedAt: report.completedAt,
  });

  const reportsDir = fileURLToPath(new URL('../../reports/', import.meta.url));
  mkdirSync(reportsDir, { recursive: true });
  const file = `${reportsDir}evaluation-${report.completedAt.toISOString().replaceAll(':', '-')}.json`;
  writeFileSync(
    file,
    JSON.stringify({ provider: infra.llm.name, model: infra.llm.model, ...report }, null, 2),
  );
  console.log(`\n${passed}/${report.results.length} passed. Report written to ${file}`);

  if (report.metrics.pass_rate < minPassRate) process.exitCode = 1;
} finally {
  await infra.database.db.delete(users).where(like(users.email, `%@${EVAL_DOMAIN}`));
  await app.close();
  await infra.close();
}
