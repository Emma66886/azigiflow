import { z } from 'zod';
import { errorEnvelopeSchema } from '../errors/error-envelope.js';

export const timestamp = z.iso.datetime();
export const nullableTimestamp = z.iso.datetime().nullable();

export const idParams = z.object({ id: z.uuid() });

export const idempotencyHeaders = z.object({
  'idempotency-key': z
    .string()
    .min(8)
    .max(128)
    .regex(/^[A-Za-z0-9._:-]+$/, 'Use letters, digits, dot, dash, underscore or colon')
    .optional(),
});

export const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.string().max(200).optional(),
});

export const pageMeta = z.object({
  next_cursor: z.string().nullable(),
  has_more: z.boolean(),
});

export const noContent = z.null().describe('No content');

/** Error responses shared by authenticated routes, for the OpenAPI document. */
export const errorResponses = {
  401: errorEnvelopeSchema,
  403: errorEnvelopeSchema,
  404: errorEnvelopeSchema,
  409: errorEnvelopeSchema,
  422: errorEnvelopeSchema,
  429: errorEnvelopeSchema,
};

export const iso = (value: Date) => value.toISOString();
export const isoOrNull = (value: Date | null) => (value ? value.toISOString() : null);
