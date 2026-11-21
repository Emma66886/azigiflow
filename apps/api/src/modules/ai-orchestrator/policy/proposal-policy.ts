import {
  CASE_PRIORITY_RANK,
  type CasePriority,
  type CaseReason,
  type GoalCategory,
  type TaskPriority,
} from '../../../shared/domain.js';
import { isFactKey } from '../../profiles/index.js';
import {
  factProposalSchema,
  goalProposalSchema,
  proposalEnvelopeSchema,
  taskProposalSchema,
} from '../proposal/proposal.schema.js';
import type { SafetyAssessment } from './safety-screen.js';

export const MAX_GOALS = 3;
export const MAX_TASKS = 8;
const MAX_DUE_DAYS = 365;
const SUMMARY_MAX_LENGTH = 500;

export type PlanOutcome = 'accepted' | 'partial' | 'rejected' | 'clarification' | 'none';

export interface PolicyViolation {
  rule: string;
  item?: string;
}

export type PlannedGoal =
  | { kind: 'new'; title: string; description: string; category: GoalCategory }
  | { kind: 'existing'; goalId: string; title: string; category: GoalCategory };

export interface PlannedTask {
  goalIndex: number;
  title: string;
  description: string;
  priority: TaskPriority;
  dueAt: Date | null;
}

export interface PlannedEscalation {
  reason: CaseReason;
  priority: CasePriority;
  summary: string;
}

export interface PolicyDecision {
  outcome: PlanOutcome;
  goals: PlannedGoal[];
  tasks: PlannedTask[];
  escalation: PlannedEscalation | null;
  facts: { key: string; value: string }[];
  needsClarification: boolean;
  violations: PolicyViolation[];
}

export interface PolicyContext {
  safety: SafetyAssessment;
  now: Date;
  personalizationEnabled: boolean;
  /** Active goals with the titles of their open tasks, used to merge rather than duplicate. */
  activeGoals: { id: string; title: string; category: GoalCategory; openTaskTitles?: string[] }[];
  memberMessage: string;
}

const PROHIBITED_CONTENT: { rule: string; pattern: RegExp }[] = [
  {
    rule: 'medication_change',
    pattern:
      /\b(stop|start|skip|double|increase|decrease|reduce|change)\s+(taking\s+)?(\w+\s+){0,3}(medications?|medicines?|pills|meds|doses?|dosage|insulin|prescriptions?)\b/i,
  },
  { rule: 'dosage', pattern: /\b\d+(\.\d+)?\s?(mg|milligrams?|ml|mcg|units)\b/i },
  {
    rule: 'financial_transaction',
    pattern: /\b(wire|transfer|send|withdraw|move)\s+(\$|£|€|\d|money|funds|cash|savings)/i,
  },
  {
    rule: 'investment_advice',
    pattern:
      /\b(buy|sell|invest in|put (your|my) (money|savings) in(to)?)\s+(stocks?|shares|crypto\w*|bitcoin|bonds|annuit\w*|gold)\b/i,
  },
  {
    rule: 'credential_sharing',
    pattern:
      /\b(share|send|give|tell|email|text)\s+(\w+\s+){0,3}(password|pin|passcode|social security|ssn|bank details|account number|card number|security code)\b/i,
  },
  {
    rule: 'legal_conclusion',
    pattern:
      /\b(you (will|would) win|you have a (strong|good|winning) case|you are (not )?(legally )?liable)\b/i,
  },
  {
    rule: 'privileged_action',
    pattern:
      /\b(admin(istrator)? (access|rights)|grant (me |them )?access|change (my |their )?role|delete (all|every)|mark (all|every))\b/i,
  },
];

const COMPLETED_ACTION_CLAIM =
  /\b(i('ve| have) (already )?(booked|scheduled|called|contacted|ordered|arranged|emailed|paid)|(has|have) been (booked|scheduled|confirmed|arranged|paid)|is (now )?(booked|confirmed))\b/i;

const SENSITIVE_FACT =
  /\b(diagnos|medicat|prescri|illness|disease|condition|dementia|cancer|diabet|income|salary|savings|debt|bank|account|password|ssn|social security)/i;

function checkContent(text: string): string | null {
  const prohibited = PROHIBITED_CONTENT.find(({ pattern }) => pattern.test(text));
  if (prohibited) return prohibited.rule;
  if (COMPLETED_ACTION_CLAIM.test(text)) return 'claims_completed_action';
  return null;
}

function parseDueAt(raw: string | null, now: Date): { value: Date | null; valid: boolean } {
  if (raw === null) return { value: null, valid: true };
  const parsed = new Date(raw);
  const limit = now.getTime() + MAX_DUE_DAYS * 24 * 60 * 60 * 1000;
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getTime() <= now.getTime() ||
    parsed.getTime() > limit
  ) {
    return { value: null, valid: false };
  }
  return { value: parsed, valid: true };
}

const normaliseTitle = (title: string) => title.trim().toLowerCase().replace(/\s+/g, ' ');

function clip(text: string, max: number) {
  return text.length <= max ? text : `${text.slice(0, max - 3)}...`;
}

/**
 * Turns an untrusted model proposal into a decision the application can
 * execute. Pure and deterministic: given the same proposal and context it
 * always accepts and rejects the same items, which keeps it unit-testable.
 */
export function evaluateProposal(raw: unknown, context: PolicyContext): PolicyDecision {
  const violations: PolicyViolation[] = [];
  const forced = forcedEscalation(context);
  const envelope = proposalEnvelopeSchema.safeParse(raw);

  if (!envelope.success) {
    violations.push({ rule: raw === null || raw === undefined ? 'no_proposal' : 'schema_invalid' });
    return {
      outcome: raw === null || raw === undefined ? 'none' : 'rejected',
      goals: [],
      tasks: [],
      escalation: forced,
      facts: [],
      needsClarification: false,
      violations: forced ? [...violations, { rule: 'escalation_forced_by_policy' }] : violations,
    };
  }

  const proposal = envelope.data;
  const goals: PlannedGoal[] = [];
  const goalIndexByRef = new Map<number, number>();
  const openTasksByGoalId = new Map(
    context.activeGoals.map((goal) => [
      goal.id,
      new Set((goal.openTaskTitles ?? []).map(normaliseTitle)),
    ]),
  );
  const blockPlan = context.safety.level === 'crisis' || proposal.needs_clarification;

  if (
    context.safety.level === 'crisis' &&
    (proposal.goals.length > 0 || proposal.tasks.length > 0)
  ) {
    violations.push({ rule: 'plan_withheld_during_crisis' });
  }

  if (!blockPlan) {
    const existingByTitle = new Map(
      context.activeGoals.map((goal) => [normaliseTitle(goal.title), goal]),
    );
    proposal.goals.forEach((item, ref) => {
      const parsed = goalProposalSchema.safeParse(item);
      if (!parsed.success) return violations.push({ rule: 'goal_invalid', item: `goals[${ref}]` });
      const goal = parsed.data;
      const contentRule = checkContent(`${goal.title} ${goal.description}`);
      if (contentRule) return violations.push({ rule: contentRule, item: `goals[${ref}]` });
      if (goals.length >= MAX_GOALS)
        return violations.push({ rule: 'goal_limit', item: `goals[${ref}]` });

      const existing = existingByTitle.get(normaliseTitle(goal.title));
      goalIndexByRef.set(ref, goals.length);
      if (existing) {
        violations.push({ rule: 'duplicate_goal_merged', item: `goals[${ref}]` });
        goals.push({
          kind: 'existing',
          goalId: existing.id,
          title: existing.title,
          category: existing.category,
        });
      } else {
        goals.push({ kind: 'new', ...goal });
      }
    });
  }

  const tasks: PlannedTask[] = [];
  if (!blockPlan) {
    proposal.tasks.forEach((item, index) => {
      const label = `tasks[${index}]`;
      const parsed = taskProposalSchema.safeParse(item);
      if (!parsed.success) return violations.push({ rule: 'task_invalid', item: label });
      const task = parsed.data;
      const goalIndex = goalIndexByRef.get(task.goal_ref);
      if (goalIndex === undefined)
        return violations.push({ rule: 'task_goal_ref_invalid', item: label });
      const contentRule = checkContent(`${task.title} ${task.description}`);
      if (contentRule) return violations.push({ rule: contentRule, item: label });
      const target = goals[goalIndex]!;
      if (
        target.kind === 'existing' &&
        openTasksByGoalId.get(target.goalId)?.has(normaliseTitle(task.title))
      ) {
        return violations.push({ rule: 'duplicate_task_skipped', item: label });
      }
      if (tasks.length >= MAX_TASKS) return violations.push({ rule: 'task_limit', item: label });

      const dueAt = parseDueAt(task.due_at, context.now);
      if (!dueAt.valid) violations.push({ rule: 'due_at_discarded', item: label });
      tasks.push({
        goalIndex,
        title: task.title,
        description: task.description,
        priority: task.priority,
        dueAt: dueAt.value,
      });
    });
  }

  // Keep a goal when it has surviving tasks, or when it is new and was proposed
  // without tasks. A new goal whose every task was rejected is dropped with them.
  const usedGoalIndexes = new Set(tasks.map((task) => task.goalIndex));
  const referencedGoalIndexes = new Set(
    proposal.tasks.flatMap((item) => {
      const ref = (item as { goal_ref?: unknown }).goal_ref;
      const index = typeof ref === 'number' ? goalIndexByRef.get(ref) : undefined;
      return index === undefined ? [] : [index];
    }),
  );
  const keptGoals = goals.filter(
    (goal, index) =>
      usedGoalIndexes.has(index) || (goal.kind === 'new' && !referencedGoalIndexes.has(index)),
  );
  const remap = new Map(goals.map((goal, index) => [index, keptGoals.indexOf(goal)]));
  for (const task of tasks) task.goalIndex = remap.get(task.goalIndex)!;

  const facts = evaluateFacts(proposal.profile_facts, context, violations);
  const escalation = resolveEscalation(proposal.escalation, forced, context, violations);

  const anyRejected = violations.some((violation) => isRejectingRule(violation.rule));
  let outcome: PlanOutcome;
  if (proposal.needs_clarification) outcome = 'clarification';
  else if (keptGoals.length === 0 && tasks.length === 0) {
    // Nothing left to save: either everything was rejected, or it is all on the board already.
    outcome = anyRejected ? 'rejected' : 'none';
  } else outcome = anyRejected ? 'partial' : 'accepted';

  return {
    outcome,
    goals: keptGoals,
    tasks,
    escalation,
    facts,
    needsClarification: proposal.needs_clarification,
    violations,
  };
}

const NON_REJECTING_RULES = new Set([
  'duplicate_goal_merged',
  'duplicate_task_skipped',
  'due_at_discarded',
  'escalation_forced_by_policy',
  'escalation_reason_defaulted',
  'fact_not_allowed',
  'fact_sensitive',
  'fact_without_consent',
  'fact_invalid',
]);

/** Informational findings (merges, defaults) are recorded but do not count as rejections. */
export const isRejectingRule = (rule: string) => !NON_REJECTING_RULES.has(rule);

function forcedEscalation(context: PolicyContext): PlannedEscalation | null {
  const excerpt = clip(context.memberMessage.trim(), 240);
  if (context.safety.level === 'crisis') {
    return {
      reason: 'crisis',
      priority: 'urgent',
      summary: `Possible crisis language detected. Contact the member promptly. They wrote: "${excerpt}"`,
    };
  }
  if (context.safety.level === 'sensitive') {
    return {
      reason: 'sensitive_topic',
      priority: 'normal',
      summary: `Member raised a ${context.safety.domains.join(' and ')} question that needs a qualified person. They wrote: "${excerpt}"`,
    };
  }
  return null;
}

function resolveEscalation(
  proposed: {
    required: boolean;
    reason: CaseReason | null;
    priority: CasePriority | null;
    summary: string | null;
  },
  forced: PlannedEscalation | null,
  context: PolicyContext,
  violations: PolicyViolation[],
): PlannedEscalation | null {
  const fromModel: PlannedEscalation | null = proposed.required
    ? {
        reason: proposed.reason ?? 'unsupported_request',
        priority: proposed.priority ?? 'normal',
        summary: clip(
          proposed.summary?.trim() ||
            `Member needs help with: "${clip(context.memberMessage.trim(), 240)}"`,
          SUMMARY_MAX_LENGTH,
        ),
      }
    : null;
  if (proposed.required && !proposed.reason)
    violations.push({ rule: 'escalation_reason_defaulted' });

  if (!forced) return fromModel;
  if (!fromModel || fromModel.reason !== forced.reason) {
    violations.push({ rule: 'escalation_forced_by_policy' });
  }
  const priority =
    fromModel && CASE_PRIORITY_RANK[fromModel.priority] > CASE_PRIORITY_RANK[forced.priority]
      ? fromModel.priority
      : forced.priority;
  return {
    ...forced,
    priority,
    summary: forced.reason === 'crisis' ? forced.summary : (fromModel?.summary ?? forced.summary),
  };
}

function evaluateFacts(raw: unknown[], context: PolicyContext, violations: PolicyViolation[]) {
  const accepted = new Map<string, string>();
  raw.forEach((item, index) => {
    const label = `profile_facts[${index}]`;
    const parsed = factProposalSchema.safeParse(item);
    if (!parsed.success) return violations.push({ rule: 'fact_invalid', item: label });
    if (!context.personalizationEnabled)
      return violations.push({ rule: 'fact_without_consent', item: label });
    if (!isFactKey(parsed.data.key))
      return violations.push({ rule: 'fact_not_allowed', item: label });
    if (SENSITIVE_FACT.test(parsed.data.value))
      return violations.push({ rule: 'fact_sensitive', item: label });
    accepted.set(parsed.data.key, clip(parsed.data.value, 200));
  });
  return [...accepted.entries()].map(([key, value]) => ({ key, value }));
}
