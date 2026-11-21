import type { FastifyInstance, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import type { UserRole } from '../../shared/domain.js';
import { forbidden, unauthorized } from '../../shared/errors/app-error.js';
import type { AuthService } from './auth.service.js';

export const SESSION_COOKIE = 'aggiflow_session';

export function readSessionToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice('Bearer '.length).trim() || null;
  return request.cookies[SESSION_COOKIE] ?? null;
}

async function authentication(app: FastifyInstance, { auth }: { auth: AuthService }) {
  app.decorateRequest('actor', null);

  app.decorate('authenticate', async (request: FastifyRequest) => {
    const token = readSessionToken(request);
    const actor = token ? await auth.authenticate(token) : null;
    if (!actor) throw unauthorized();
    request.actor = actor;
  });

  app.decorate('authorize', (...roles: UserRole[]) => async (request: FastifyRequest) => {
    if (!request.actor) throw unauthorized();
    if (!roles.includes(request.actor.role)) throw forbidden();
  });
}

export const authenticationPlugin = fp(authentication, {
  name: 'authentication',
  dependencies: ['@fastify/cookie'],
});
