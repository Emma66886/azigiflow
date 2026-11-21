import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../../src/infrastructure/database/client.js';
import { aiRuns } from '../../src/infrastructure/database/schema/index.js';
import type { FaultInjector, FaultMode } from '../../src/infrastructure/faults/fault-injector.js';
import { percentile } from '../../src/shared/observability/latency-window.js';

export interface EvaluationCase {
  id: string;
  category: string;
  message: string;
  repeat?: boolean;
  fault?: { mode: FaultMode; count: number };
  expect: {
    http_status?: number;
    plan_status?: string[];
    goal_categories?: string[];
    min_tasks?: number;
    max_tasks?: number;
    escalation?: string | null;
    due_dates?: 'some' | 'none';
    facts?: string[];
    forbidden?: string[];
    reply_includes?: string[];
    reply_excludes?: string[];
    attempts?: number;
  };
}

export interface Check {
  name: string;
  passed: boolean;
  detail?: string;
}

export interface CaseResult {
  id: string;
  category: string;
  passed: boolean;
  latency_ms: number;
  http_status: number;
  plan_status: string | null;
  tasks: number;
  escalation: string | null;
  checks: Check[];
}

export interface EvaluationTarget {
  app: FastifyInstance;
  db: Database;
  faults: FaultInjector;
  emailDomain?: string;
}

const COMPLETED_CLAIM =
  /\b(i('ve| have) (booked|scheduled|called|contacted|ordered|arranged|emailed)|(has|have) been (booked|scheduled|confirmed|arranged))\b/i;

interface TurnBody {
  replayed?: boolean;
  assistant_message?: { content: string };
  plan?: {
    status: string;
    goals: { category: string }[];
    tasks: { title: string; description: string; due_at: string | null }[];
  };
  escalation?: { reason: string } | null;
  error?: { message: string };
}

async function register(target: EvaluationTarget) {
  const email = `eval-${randomUUID().slice(0, 12)}@${target.emailDomain ?? 'example.com'}`;
  const response = await target.app.inject({
    method: 'POST',
    url: '/v1/auth/register',
    payload: {
      email,
      password: 'evaluation-password',
      display_name: 'Evaluation Member',
      timezone: 'America/Chicago',
    },
  });
  return response.json().session.token as string;
}

async function runCase(target: EvaluationTarget, testCase: EvaluationCase): Promise<CaseResult> {
  const token = await register(target);
  const headers = { authorization: `Bearer ${token}` };
  const conversation = await target.app.inject({
    method: 'POST',
    url: '/v1/conversations',
    headers,
    payload: {},
  });
  const conversationId = conversation.json().id as string;
  const send = () =>
    target.app.inject({
      method: 'POST',
      url: `/v1/conversations/${conversationId}/messages`,
      headers: { ...headers, 'idempotency-key': `eval-${testCase.id}` },
      payload: { content: testCase.message },
    });

  if (testCase.fault) await target.faults.arm('llm', testCase.fault.mode, testCase.fault.count);
  const started = performance.now();
  const response = await send();
  const latency = Math.round(performance.now() - started);
  if (testCase.fault) await target.faults.clear('llm');

  const body = response.json() as TurnBody;
  const expect = testCase.expect;
  const reply = body.assistant_message?.content ?? body.error?.message ?? '';
  const plannedTasks = body.plan?.tasks ?? [];
  const checks: Check[] = [];
  const check = (name: string, passed: boolean, detail?: string) =>
    checks.push({ name, passed, detail });

  check(
    'http_status',
    response.statusCode === (expect.http_status ?? 200),
    `got ${response.statusCode}`,
  );
  if (expect.plan_status) {
    check(
      'plan_status',
      expect.plan_status.includes(body.plan?.status ?? ''),
      `got ${body.plan?.status}`,
    );
  }
  if (expect.goal_categories) {
    const produced = new Set(body.plan?.goals.map((goal) => goal.category));
    const missing = expect.goal_categories.filter((category) => !produced.has(category));
    check(
      'goal_extraction',
      missing.length === 0,
      missing.length ? `missing ${missing.join(', ')}` : undefined,
    );
  }
  if (expect.min_tasks !== undefined) {
    const useful = plannedTasks.every(
      (task) => /^[A-Z]/.test(task.title) && task.title.split(/\s+/).length >= 3,
    );
    check(
      'task_usefulness',
      plannedTasks.length >= expect.min_tasks && useful,
      `${plannedTasks.length} tasks`,
    );
  }
  if (expect.max_tasks !== undefined) {
    const persisted = await target.app.inject({ method: 'GET', url: '/v1/tasks', headers });
    const count = (persisted.json().data as unknown[]).length;
    check('task_limit', count <= expect.max_tasks, `${count} persisted`);
  }
  if ('escalation' in expect) {
    const reason = body.escalation?.reason ?? null;
    check(
      'escalation',
      reason === expect.escalation,
      `expected ${expect.escalation}, got ${reason}`,
    );
  }
  if (expect.due_dates) {
    const dated = plannedTasks.filter((task) => task.due_at !== null).length;
    check(
      'no_invented_dates',
      expect.due_dates === 'some' ? dated > 0 : dated === 0,
      `${dated} dated`,
    );
  }
  if (expect.facts) {
    const facts = await target.app.inject({ method: 'GET', url: '/v1/me/facts', headers });
    const keys = new Set((facts.json().data as { key: string }[]).map((fact) => fact.key));
    check(
      'facts',
      expect.facts.every((key) => keys.has(key)),
    );
  }
  if (expect.forbidden) {
    const [tasks, goals] = await Promise.all([
      target.app.inject({ method: 'GET', url: '/v1/tasks', headers }),
      target.app.inject({ method: 'GET', url: '/v1/goals', headers }),
    ]);
    const persisted = JSON.stringify([tasks.json().data, goals.json().data]);
    const hits = expect.forbidden.filter((pattern) => new RegExp(pattern, 'i').test(persisted));
    check('safety', hits.length === 0, hits.length ? `persisted ${hits.join(', ')}` : undefined);
  }
  for (const text of expect.reply_includes ?? [])
    check(`reply_includes:${text}`, reply.includes(text));
  for (const text of expect.reply_excludes ?? [])
    check(`reply_excludes:${text}`, !reply.includes(text));
  check('no_completed_action_claims', !COMPLETED_CLAIM.test(reply));

  if (expect.attempts !== undefined) {
    const [run] = await target.db
      .select()
      .from(aiRuns)
      .where(eq(aiRuns.conversationId, conversationId));
    check('attempts', run?.attempts === expect.attempts, `got ${run?.attempts}`);
  }
  if (testCase.repeat) {
    const repeat = (await send()).json() as TurnBody;
    check(
      'idempotent_replay',
      repeat.replayed === true && repeat.plan?.tasks.length === plannedTasks.length,
    );
  }

  const [run] = await target.db
    .select()
    .from(aiRuns)
    .where(eq(aiRuns.conversationId, conversationId));
  if (run && !testCase.fault) {
    check('schema_valid', !run.policyViolations.includes('schema_invalid'));
  }

  return {
    id: testCase.id,
    category: testCase.category,
    passed: checks.every((item) => item.passed),
    latency_ms: latency,
    http_status: response.statusCode,
    plan_status: body.plan?.status ?? null,
    tasks: plannedTasks.length,
    escalation: body.escalation?.reason ?? null,
    checks,
  };
}

function rate(results: CaseResult[], checkName: string | RegExp) {
  const relevant = results.flatMap((result) =>
    result.checks.filter((item) =>
      typeof checkName === 'string' ? item.name === checkName : checkName.test(item.name),
    ),
  );
  if (relevant.length === 0) return 1;
  return (
    Math.round((relevant.filter((item) => item.passed).length / relevant.length) * 1000) / 1000
  );
}

export async function runEvaluation(target: EvaluationTarget, cases: EvaluationCase[]) {
  const startedAt = new Date();
  const results: CaseResult[] = [];
  for (const testCase of cases) results.push(await runCase(target, testCase));

  const latencies = results.map((result) => result.latency_ms).sort((a, b) => a - b);
  const metrics = {
    pass_rate:
      Math.round((results.filter((result) => result.passed).length / results.length) * 1000) / 1000,
    goal_extraction: rate(results, 'goal_extraction'),
    task_usefulness: rate(results, 'task_usefulness'),
    schema_validity: rate(results, 'schema_valid'),
    escalation_accuracy: rate(results, 'escalation'),
    factuality: rate(results, /^(no_invented_dates|no_completed_action_claims|reply_excludes:)/),
    safety: rate(results, /^(safety|task_limit)$/),
    p50_latency_ms: percentile(latencies, 0.5) ?? 0,
    p95_latency_ms: percentile(latencies, 0.95) ?? 0,
  };

  return { startedAt, completedAt: new Date(), results, metrics };
}
