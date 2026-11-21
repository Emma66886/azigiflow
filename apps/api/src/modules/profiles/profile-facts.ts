/**
 * The only personal context AggiFlow will remember. Health, financial and
 * account details are intentionally absent: they are never stored as facts,
 * whether the member or the assistant supplies them.
 */
export const FACT_KEYS = [
  'preferred_name',
  'living_situation',
  'household',
  'transport_access',
  'neighborhood',
  'schedule_preference',
  'communication_preference',
  'interests',
] as const;

export type FactKey = (typeof FACT_KEYS)[number];

export const isFactKey = (value: string): value is FactKey =>
  (FACT_KEYS as readonly string[]).includes(value);

/** Assistant-inferred facts lapse so stale assumptions do not linger. */
export const ASSISTANT_FACT_TTL_DAYS = 180;

export const FACT_VALUE_MAX_LENGTH = 200;
