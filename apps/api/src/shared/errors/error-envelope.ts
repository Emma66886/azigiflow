import { z } from 'zod';

export const errorEnvelopeSchema = z
  .object({
    error: z.object({
      code: z.string(),
      message: z.string(),
      request_id: z.string(),
      details: z.array(z.object({ field: z.string(), message: z.string() })).optional(),
    }),
  })
  .meta({ id: 'ErrorEnvelope' });

export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

export function errorEnvelope(
  requestId: string,
  code: string,
  message: string,
  details?: { field: string; message: string }[],
): ErrorEnvelope {
  return {
    error: {
      code,
      message,
      request_id: requestId,
      ...(details && details.length > 0 ? { details } : {}),
    },
  };
}
