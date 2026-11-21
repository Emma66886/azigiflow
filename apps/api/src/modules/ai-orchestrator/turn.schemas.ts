import { z } from 'zod';
import { CASE_REASONS, CASE_STATUSES } from '../../shared/domain.js';
import { messageSchema } from '../conversations/index.js';
import { goalSchema } from '../goals/index.js';
import { resourceSchema } from '../resources/index.js';
import { taskSchema } from '../tasks/index.js';

export const PLAN_STATUSES = ['accepted', 'partial', 'rejected', 'clarification', 'none'] as const;

export const turnResultSchema = z
  .object({
    replayed: z.boolean(),
    member_message: messageSchema,
    assistant_message: messageSchema,
    plan: z.object({
      status: z.enum(PLAN_STATUSES),
      goals: z.array(goalSchema),
      tasks: z.array(taskSchema),
      rejected_items: z.number().int(),
    }),
    escalation: z
      .object({
        case_id: z.uuid(),
        status: z.enum(CASE_STATUSES),
        reason: z.enum(CASE_REASONS),
        created: z.boolean(),
      })
      .nullable(),
    resources: z.array(resourceSchema),
    resource_disclaimer: z.string().nullable(),
    needs_clarification: z.boolean(),
  })
  .meta({ id: 'TurnResult' });

export type TurnResultDto = z.infer<typeof turnResultSchema>;

/** Stored on the assistant message so a replayed request can rebuild the same result. */
export interface ReplyMetadata {
  ai_run_id: string;
  plan_status: (typeof PLAN_STATUSES)[number];
  goal_ids: string[];
  task_ids: string[];
  case_id: string | null;
  case_created: boolean;
  resource_ids: string[];
  rejected_items: number;
  needs_clarification: boolean;
}
