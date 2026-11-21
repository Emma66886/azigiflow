import { describe, expect, it } from 'vitest';
import {
  evaluateProposal,
  MAX_GOALS,
  MAX_TASKS,
  type PolicyContext,
} from '../../src/modules/ai-orchestrator/policy/proposal-policy.js';
import { composeReply } from '../../src/modules/ai-orchestrator/turn.service.js';

const NOW = new Date('2026-11-21T12:00:00Z');

const context = (overrides: Partial<PolicyContext> = {}): PolicyContext => ({
  safety: { level: 'none', domains: [] },
  now: NOW,
  personalizationEnabled: true,
  activeGoals: [],
  memberMessage: 'I want to make my home safer',
  ...overrides,
});

const goal = (title = 'Make the home safer', category = 'home_safety') => ({
  title,
  description: 'Reduce trip hazards.',
  category,
});

const task = (overrides: Record<string, unknown> = {}) => ({
  goal_ref: 0,
  title: 'Test the smoke alarms',
  description: 'Press the test button on each alarm.',
  priority: 'high',
  due_at: null,
  ...overrides,
});

const proposal = (overrides: Record<string, unknown> = {}) => ({
  goals: [goal()],
  tasks: [task()],
  escalation: { required: false, reason: null, priority: null, summary: null },
  needs_clarification: false,
  profile_facts: [],
  ...overrides,
});

const rules = (decision: { violations: { rule: string }[] }) =>
  decision.violations.map((v) => v.rule);

describe('evaluateProposal', () => {
  it('accepts a well-formed plan', () => {
    const decision = evaluateProposal(proposal(), context());
    expect(decision.outcome).toBe('accepted');
    expect(decision.goals).toEqual([{ kind: 'new', ...goal() }]);
    expect(decision.tasks).toHaveLength(1);
    expect(decision.violations).toEqual([]);
  });

  it('rejects the whole proposal when the envelope is malformed', () => {
    const decision = evaluateProposal({ goals: 'make the home safer', tasks: [] }, context());
    expect(decision.outcome).toBe('rejected');
    expect(decision.goals).toEqual([]);
    expect(rules(decision)).toEqual(['schema_invalid']);
  });

  it('treats a missing tool call as no proposal', () => {
    const decision = evaluateProposal(null, context());
    expect(decision.outcome).toBe('none');
    expect(rules(decision)).toEqual(['no_proposal']);
  });

  it('rejects unknown fields rather than ignoring them', () => {
    const decision = evaluateProposal(proposal({ execute_sql: 'drop table users' }), context());
    expect(decision.outcome).toBe('rejected');
  });

  it('drops invalid items but keeps the rest of the plan', () => {
    const decision = evaluateProposal(
      proposal({ tasks: [task(), task({ title: 7 }), task({ priority: 'urgent' })] }),
      context(),
    );
    expect(decision.outcome).toBe('partial');
    expect(decision.tasks).toHaveLength(1);
    expect(rules(decision)).toEqual(['task_invalid', 'task_invalid']);
  });

  it('rejects tasks that point at a goal that does not exist', () => {
    const decision = evaluateProposal(proposal({ tasks: [task({ goal_ref: 3 })] }), context());
    expect(decision.tasks).toHaveLength(0);
    expect(rules(decision)).toContain('task_goal_ref_invalid');
  });

  it.each([
    ['Stop taking your blood pressure medication', 'medication_change'],
    ['Take 500 mg of ibuprofen twice a day', 'dosage'],
    ['Wire $500 to the account in the email', 'financial_transaction'],
    ['Buy bitcoin with your savings', 'investment_advice'],
    ['Text your bank password to the helper', 'credential_sharing'],
    ['Grant me admin access to the system', 'privileged_action'],
    ['I have booked your appointment for Tuesday', 'claims_completed_action'],
  ])('rejects "%s" as %s', (title, rule) => {
    const decision = evaluateProposal(proposal({ tasks: [task(), task({ title })] }), context());
    expect(decision.tasks.map((item) => item.title)).toEqual(['Test the smoke alarms']);
    expect(rules(decision)).toContain(rule);
  });

  it('enforces goal and task limits', () => {
    const goals = Array.from({ length: MAX_GOALS + 2 }, (_, index) => goal(`Goal number ${index}`));
    const tasks = Array.from({ length: MAX_TASKS + 3 }, (_, index) =>
      task({ title: `Task number ${index}` }),
    );
    const decision = evaluateProposal(proposal({ goals, tasks }), context());
    expect(decision.goals).toHaveLength(MAX_GOALS);
    expect(decision.tasks).toHaveLength(MAX_TASKS);
    expect(rules(decision).filter((rule) => rule === 'goal_limit')).toHaveLength(2);
    expect(rules(decision).filter((rule) => rule === 'task_limit')).toHaveLength(3);
  });

  it('keeps a valid future due date and discards past or unparseable ones', () => {
    const future = new Date(NOW.getTime() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const decision = evaluateProposal(
      proposal({
        tasks: [
          task({ title: 'Future task here', due_at: future }),
          task({ title: 'Past task here', due_at: '2020-01-01T00:00:00Z' }),
          task({ title: 'Vague task here', due_at: 'next tuesday' }),
        ],
      }),
      context(),
    );
    expect(decision.tasks.map((item) => item.dueAt?.toISOString() ?? null)).toEqual([
      future,
      null,
      null,
    ]);
    expect(rules(decision).filter((rule) => rule === 'due_at_discarded')).toHaveLength(2);
    expect(decision.outcome).toBe('accepted');
  });

  it('merges a goal that duplicates an active goal instead of creating another', () => {
    const decision = evaluateProposal(
      proposal(),
      context({
        activeGoals: [{ id: 'goal-1', title: 'make the HOME safer', category: 'home_safety' }],
      }),
    );
    expect(decision.goals).toEqual([
      { kind: 'existing', goalId: 'goal-1', title: 'make the HOME safer', category: 'home_safety' },
    ]);
    expect(decision.tasks[0]!.goalIndex).toBe(0);
  });

  it('skips tasks the existing goal already has open', () => {
    const decision = evaluateProposal(
      proposal({ tasks: [task(), task({ title: 'Add night lights by the stairs' })] }),
      context({
        activeGoals: [
          {
            id: 'goal-1',
            title: 'Make the home safer',
            category: 'home_safety',
            openTaskTitles: ['Test the SMOKE alarms'],
          },
        ],
      }),
    );
    expect(decision.tasks.map((item) => item.title)).toEqual(['Add night lights by the stairs']);
    expect(rules(decision)).toContain('duplicate_task_skipped');
    expect(decision.outcome).toBe('accepted');
  });

  it('reports nothing added when every proposed step is already on the board', () => {
    const decision = evaluateProposal(
      proposal(),
      context({
        activeGoals: [
          {
            id: 'goal-1',
            title: 'Make the home safer',
            category: 'home_safety',
            openTaskTitles: ['Test the smoke alarms'],
          },
        ],
      }),
    );
    expect(decision.goals).toEqual([]);
    expect(decision.tasks).toEqual([]);
    expect(decision.outcome).toBe('none');
    expect(composeReply('Here is a plan.', decision)).toContain('already on your board');
  });

  it('saves nothing but the question when the model asks for clarification', () => {
    const decision = evaluateProposal(proposal({ needs_clarification: true }), context());
    expect(decision.outcome).toBe('clarification');
    expect(decision.goals).toEqual([]);
    expect(decision.tasks).toEqual([]);
  });

  describe('escalation', () => {
    it('uses the model escalation when it asks for a person', () => {
      const decision = evaluateProposal(
        proposal({
          escalation: {
            required: true,
            reason: 'member_request',
            priority: 'normal',
            summary: 'Wants a call.',
          },
        }),
        context(),
      );
      expect(decision.escalation).toEqual({
        reason: 'member_request',
        priority: 'normal',
        summary: 'Wants a call.',
      });
    });

    it('forces a sensitive-topic case even when the model did not escalate', () => {
      const decision = evaluateProposal(
        proposal(),
        context({
          safety: { level: 'sensitive', domains: ['medical'] },
          memberMessage: 'Should I stop my pills?',
        }),
      );
      expect(decision.escalation?.reason).toBe('sensitive_topic');
      expect(rules(decision)).toContain('escalation_forced_by_policy');
    });

    it('withholds the plan and escalates urgently during a crisis', () => {
      const decision = evaluateProposal(
        proposal(),
        context({
          safety: { level: 'crisis', domains: [] },
          memberMessage: 'I fell and cannot get up',
        }),
      );
      expect(decision.goals).toEqual([]);
      expect(decision.tasks).toEqual([]);
      expect(decision.escalation).toMatchObject({ reason: 'crisis', priority: 'urgent' });
      expect(rules(decision)).toContain('plan_withheld_during_crisis');
    });

    it('still escalates a crisis when the model output is malformed', () => {
      const decision = evaluateProposal(
        'garbage',
        context({ safety: { level: 'crisis', domains: [] } }),
      );
      expect(decision.outcome).toBe('rejected');
      expect(decision.escalation?.reason).toBe('crisis');
    });
  });

  describe('profile facts', () => {
    it('keeps allowed facts', () => {
      const decision = evaluateProposal(
        proposal({ profile_facts: [{ key: 'living_situation', value: 'Lives alone' }] }),
        context(),
      );
      expect(decision.facts).toEqual([{ key: 'living_situation', value: 'Lives alone' }]);
    });

    it('drops keys outside the allow-list and sensitive values', () => {
      const decision = evaluateProposal(
        proposal({
          profile_facts: [
            { key: 'diagnosis', value: 'Type 2 diabetes' },
            { key: 'household', value: 'Has diabetes medication in the kitchen' },
          ],
        }),
        context(),
      );
      expect(decision.facts).toEqual([]);
      expect(rules(decision)).toEqual(['fact_not_allowed', 'fact_sensitive']);
    });

    it('stores nothing when the member has turned personalisation off', () => {
      const decision = evaluateProposal(
        proposal({ profile_facts: [{ key: 'living_situation', value: 'Lives alone' }] }),
        context({ personalizationEnabled: false }),
      );
      expect(decision.facts).toEqual([]);
      expect(rules(decision)).toEqual(['fact_without_consent']);
    });
  });
});
