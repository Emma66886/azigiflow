import 'fastify';
import '@fastify/cookie';
import '@fastify/rate-limit';
import type { onRequestAsyncHookHandler, preHandlerAsyncHookHandler } from 'fastify';
import type { Actor } from '../context.js';
import type { UserRole } from '../domain.js';

declare module 'fastify' {
  interface FastifyRequest {
    actor: Actor | null;
    rawBody?: string;
  }

  interface FastifyInstance {
    /** Resolves the session cookie or bearer token into `request.actor`, or rejects with 401. */
    authenticate: onRequestAsyncHookHandler;
    /** Rejects with 403 unless the authenticated actor holds one of the roles. */
    authorize: (...roles: UserRole[]) => preHandlerAsyncHookHandler;
  }
}
