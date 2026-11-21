import type { FastifyRequest } from 'fastify';
import type { RequestContext } from '../context.js';
import { unauthorized } from '../errors/app-error.js';

export function contextOf(request: FastifyRequest): RequestContext {
  if (!request.actor) throw unauthorized();
  return { actor: request.actor, correlationId: request.id };
}
