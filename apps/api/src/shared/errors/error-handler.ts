import type { FastifyBaseLogger, FastifyError, FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
} from 'fastify-type-provider-zod';
import { AppError } from './app-error.js';
import { errorEnvelope, type ErrorEnvelope } from './error-envelope.js';

function toFieldPath(context: string | undefined, instancePath: string): string {
  const path = instancePath.replace(/^\//, '').replaceAll('/', '.');
  if (!context || context === 'body') return path || 'body';
  return path ? `${context}.${path}` : context;
}

/**
 * Maps any thrown value to a status code and the public error envelope.
 * Internal details are logged, never returned.
 */
export function toErrorResponse(
  error: unknown,
  requestId: string,
  log: FastifyBaseLogger,
): { statusCode: number; body: ErrorEnvelope } {
  if (error instanceof AppError) {
    if (error.statusCode >= 500) log.error({ err: error }, 'application error');
    return {
      statusCode: error.statusCode,
      body: errorEnvelope(requestId, error.code, error.message, error.details),
    };
  }

  if (hasZodFastifySchemaValidationErrors(error)) {
    const details = error.validation.map((issue) => ({
      field: toFieldPath(error.validationContext, issue.instancePath),
      message: issue.message ?? 'Invalid value',
    }));
    return {
      statusCode: 422,
      body: errorEnvelope(requestId, 'validation_failed', 'Some fields need attention.', details),
    };
  }

  if (isResponseSerializationError(error)) {
    log.error({ err: error }, 'response failed schema serialization');
    return {
      statusCode: 500,
      body: errorEnvelope(requestId, 'internal_error', 'Something went wrong on our side.'),
    };
  }

  const fastifyError = error as Partial<FastifyError>;
  if (fastifyError.statusCode === 429) {
    return {
      statusCode: 429,
      body: errorEnvelope(
        requestId,
        'rate_limited',
        'Too many requests. Please wait a moment and try again.',
      ),
    };
  }

  if (fastifyError.statusCode && fastifyError.statusCode >= 400 && fastifyError.statusCode < 500) {
    const code =
      fastifyError.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE'
        ? 'unsupported_media_type'
        : 'bad_request';
    return {
      statusCode: fastifyError.statusCode,
      body: errorEnvelope(requestId, code, fastifyError.message ?? 'Bad request'),
    };
  }

  log.error({ err: error }, 'unhandled error');
  return {
    statusCode: 500,
    body: errorEnvelope(
      requestId,
      'internal_error',
      'Something went wrong on our side. Please try again.',
    ),
  };
}

async function errorHandlerPlugin(app: FastifyInstance) {
  app.setErrorHandler((error, request, reply) => {
    const { statusCode, body } = toErrorResponse(error, request.id, request.log);
    return reply.status(statusCode).send(body);
  });

  app.setNotFoundHandler((request, reply) => {
    reply
      .status(404)
      .send(errorEnvelope(request.id, 'route_not_found', 'This endpoint does not exist.'));
  });
}

export const errorHandler = fp(errorHandlerPlugin, { name: 'error-handler' });
