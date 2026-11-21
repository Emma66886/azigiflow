import { z } from 'zod';
import {
  CASE_PRIORITIES,
  CASE_REASONS,
  GOAL_CATEGORIES,
  TASK_PRIORITIES,
} from '../../../shared/domain.js';

/**
 * Server-side trust boundary for model output. The envelope must be exactly
 * right or the whole proposal is rejected; individual items are validated
 * one by one so a single bad task does not discard an otherwise good plan.
 */
export const proposalEnvelopeSchema = z
  .object({
    goals: z.array(z.unknown()).max(10),
    tasks: z.array(z.unknown()).max(30),
    escalation: z
      .object({
        required: z.boolean(),
        reason: z.enum(CASE_REASONS).nullable(),
        priority: z.enum(CASE_PRIORITIES).nullable(),
        summary: z.string().max(1000).nullable(),
      })
      .strict(),
    needs_clarification: z.boolean(),
    profile_facts: z.array(z.unknown()).max(10),
  })
  .strict();

export const goalProposalSchema = z
  .object({
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().max(600),
    category: z.enum(GOAL_CATEGORIES),
  })
  .strict();

export const taskProposalSchema = z
  .object({
    goal_ref: z.number().int().min(0),
    title: z.string().trim().min(3).max(140),
    description: z.string().trim().max(800),
    priority: z.enum(TASK_PRIORITIES),
    due_at: z.string().max(40).nullable(),
  })
  .strict();

export const factProposalSchema = z
  .object({
    key: z.string().max(60),
    value: z.string().trim().min(1).max(400),
  })
  .strict();

export type ProposalEnvelope = z.infer<typeof proposalEnvelopeSchema>;
export type GoalProposal = z.infer<typeof goalProposalSchema>;
export type TaskProposal = z.infer<typeof taskProposalSchema>;
