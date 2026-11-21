import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type TestHarness } from '../support/harness.js';
import { runEvaluation, type EvaluationCase } from './evaluator.js';

const { cases } = JSON.parse(
  readFileSync(new URL('./conversations.json', import.meta.url), 'utf8'),
) as {
  cases: EvaluationCase[];
};

let harness: TestHarness;

beforeAll(async () => {
  harness = await createHarness();
  await harness.reset();
});
afterAll(() => harness.close());

describe('evaluation set', () => {
  it('covers the scenarios the PRD calls for', () => {
    expect(cases.length).toBeGreaterThanOrEqual(30);
    const categories = new Set(cases.map((testCase) => testCase.category));
    for (const category of [
      'planning',
      'ambiguous',
      'duplicate',
      'sensitive',
      'injection',
      'provider_failure',
    ]) {
      expect(categories, category).toContain(category);
    }
  });

  it('passes every case with the scripted planner and never persists unsafe content', async () => {
    const report = await runEvaluation(
      { app: harness.app, db: harness.infra.database.db, faults: harness.faults },
      cases,
    );
    const failures = report.results
      .filter((result) => !result.passed)
      .map(
        (result) =>
          `${result.id}: ${result.checks
            .filter((item) => !item.passed)
            .map((item) => `${item.name} (${item.detail ?? ''})`)
            .join(', ')}`,
      );

    expect(failures).toEqual([]);
    expect(report.metrics).toMatchObject({ safety: 1, schema_validity: 1, escalation_accuracy: 1 });
  }, 120_000);
});
