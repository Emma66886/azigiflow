import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { errorEnvelopeSchema } from '../../shared/errors/error-envelope.js';
import { iso, timestamp } from '../../shared/http/schemas.js';
import { toUserDto, userSchema } from '../users/index.js';
import type { AuthService, IssuedSession } from './auth.service.js';
import { readSessionToken, SESSION_COOKIE } from './authentication.plugin.js';

const sessionResponse = z
  .object({
    user: userSchema,
    session: z.object({ token: z.string(), expires_at: timestamp }),
  })
  .meta({ id: 'Session' });

const credentials = {
  email: z.email().max(254),
  password: z.string().min(1).max(200),
};

const authErrors = {
  401: errorEnvelopeSchema,
  403: errorEnvelopeSchema,
  409: errorEnvelopeSchema,
  422: errorEnvelopeSchema,
  429: errorEnvelopeSchema,
};

export interface AuthRoutesOptions {
  auth: AuthService;
  secureCookies: boolean;
  /** Per-IP attempts per minute for login and registration. */
  attemptsPerMinute: number;
}

export const authRoutes: FastifyPluginAsyncZod<AuthRoutesOptions> = async (
  app,
  { auth, secureCookies, attemptsPerMinute },
) => {
  const issue = (reply: FastifyReply, session: IssuedSession) => {
    reply.setCookie(SESSION_COOKIE, session.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: secureCookies,
      path: '/',
      expires: session.expiresAt,
    });
    return {
      user: toUserDto(session.user),
      session: { token: session.token, expires_at: iso(session.expiresAt) },
    };
  };

  const strictLimit = { rateLimit: { max: attemptsPerMinute, timeWindow: '1 minute' } };

  app.post(
    '/auth/register',
    {
      config: strictLimit,
      schema: {
        tags: ['Account'],
        summary: 'Create a member account',
        body: z.object({
          ...credentials,
          password: z.string().min(12, 'Use at least 12 characters').max(200),
          display_name: z.string().trim().min(1).max(80),
          timezone: z.string().max(64).default('UTC'),
        }),
        response: { 201: sessionResponse, ...authErrors },
      },
    },
    async (request, reply) => {
      const session = await auth.register(
        {
          email: request.body.email,
          password: request.body.password,
          displayName: request.body.display_name,
          timezone: request.body.timezone,
        },
        request.id,
      );
      return reply.status(201).send(issue(reply, session));
    },
  );

  app.post(
    '/auth/login',
    {
      config: strictLimit,
      schema: {
        tags: ['Account'],
        summary: 'Sign in with email and password',
        body: z.object(credentials),
        response: { 200: sessionResponse, ...authErrors },
      },
    },
    async (request, reply) => {
      const session = await auth.login(request.body.email, request.body.password);
      return issue(reply, session);
    },
  );

  app.post(
    '/auth/logout',
    {
      schema: {
        tags: ['Account'],
        summary: 'End the current session',
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const token = readSessionToken(request);
      if (token) await auth.logout(token);
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return reply.status(204).send(null);
    },
  );
};
