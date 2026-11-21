import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { USER_ROLES, USER_STATUSES } from '../../shared/domain.js';
import { errorResponses, idParams, iso, timestamp } from '../../shared/http/schemas.js';
import { contextOf } from '../../shared/http/request-context.js';
import type { UserRecord } from './users.repository.js';
import type { UsersService } from './users.service.js';

export const userSchema = z
  .object({
    id: z.uuid(),
    email: z.email(),
    display_name: z.string(),
    role: z.enum(USER_ROLES),
    status: z.enum(USER_STATUSES),
    created_at: timestamp,
  })
  .meta({ id: 'User' });

export const toUserDto = (user: UserRecord): z.infer<typeof userSchema> => ({
  id: user.id,
  email: user.email,
  display_name: user.displayName,
  role: user.role,
  status: user.status,
  created_at: iso(user.createdAt),
});

export const usersRoutes: FastifyPluginAsyncZod<{ users: UsersService }> = async (
  app,
  { users },
) => {
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', app.authorize('admin'));

  app.get(
    '/admin/users',
    {
      schema: {
        tags: ['Administration'],
        summary: 'List concierge and administrator accounts',
        response: { 200: z.object({ data: z.array(userSchema) }), ...errorResponses },
      },
    },
    async () => ({ data: (await users.listStaff()).map(toUserDto) }),
  );

  app.post(
    '/admin/users',
    {
      schema: {
        tags: ['Administration'],
        summary: 'Create a concierge or administrator account',
        body: z.object({
          email: z.email().max(254),
          display_name: z.string().trim().min(1).max(80),
          password: z.string().min(12).max(200),
          role: z.enum(['concierge', 'admin']),
        }),
        response: { 201: userSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const user = await users.createStaffAccount(contextOf(request), {
        email: request.body.email,
        displayName: request.body.display_name,
        password: request.body.password,
        role: request.body.role,
      });
      return reply.status(201).send(toUserDto(user));
    },
  );

  app.patch(
    '/admin/users/:id',
    {
      schema: {
        tags: ['Administration'],
        summary: 'Deactivate or reactivate an account',
        params: idParams,
        body: z.object({ status: z.enum(USER_STATUSES) }),
        response: { 200: userSchema, ...errorResponses },
      },
    },
    async (request) => {
      const user = await users.setStatus(
        contextOf(request),
        request.params.id,
        request.body.status,
      );
      return toUserDto(user);
    },
  );
};
