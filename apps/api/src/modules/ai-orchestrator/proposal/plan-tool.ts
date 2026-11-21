import type { LlmToolSpec } from '../../../infrastructure/llm/types.js';
import {
  CASE_PRIORITIES,
  CASE_REASONS,
  GOAL_CATEGORIES,
  TASK_PRIORITIES,
} from '../../../shared/domain.js';
import { FACT_KEYS } from '../../profiles/index.js';

const nullableEnum = (values: readonly string[]) => ({
  anyOf: [{ type: 'string', enum: [...values] }, { type: 'null' }],
});

/**
 * The shape the model is asked to produce. It is intentionally looser than
 * the server-side validation in `proposal.schema.ts` (no length limits), since
 * those limits are enforced by the application, not trusted to the model.
 */
export const PLAN_TOOL: LlmToolSpec = {
  name: 'record_plan',
  description:
    'Record the goals, tasks, escalation decision and profile facts proposed in this turn. The application validates everything before saving it. Call exactly once per turn, after writing your reply.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['goals', 'tasks', 'escalation', 'needs_clarification', 'profile_facts'],
    properties: {
      goals: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'description', 'category'],
          properties: {
            title: {
              type: 'string',
              description: 'Short goal title, for example "Make the home safer".',
            },
            description: { type: 'string', description: 'One sentence describing the outcome.' },
            category: { type: 'string', enum: [...GOAL_CATEGORIES] },
          },
        },
      },
      tasks: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['goal_ref', 'title', 'description', 'priority', 'due_at'],
          properties: {
            goal_ref: { type: 'integer', description: 'Zero-based index into goals.' },
            title: { type: 'string', description: 'A single action starting with a verb.' },
            description: { type: 'string', description: 'One or two sentences of helpful detail.' },
            priority: { type: 'string', enum: [...TASK_PRIORITIES] },
            due_at: {
              anyOf: [{ type: 'string', description: 'ISO 8601 date-time.' }, { type: 'null' }],
            },
          },
        },
      },
      escalation: {
        type: 'object',
        additionalProperties: false,
        required: ['required', 'reason', 'priority', 'summary'],
        properties: {
          required: { type: 'boolean' },
          reason: nullableEnum(CASE_REASONS),
          priority: nullableEnum(CASE_PRIORITIES),
          summary: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        },
      },
      needs_clarification: { type: 'boolean' },
      profile_facts: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['key', 'value'],
          properties: {
            key: { type: 'string', enum: [...FACT_KEYS] },
            value: { type: 'string' },
          },
        },
      },
    },
  },
};
