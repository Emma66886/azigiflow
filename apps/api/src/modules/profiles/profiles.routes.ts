import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { NOTIFICATION_CHANNELS, RECORD_SOURCES } from '../../shared/domain.js';
import {
  errorResponses,
  idParams,
  iso,
  isoOrNull,
  nullableTimestamp,
  timestamp,
} from '../../shared/http/schemas.js';
import { contextOf } from '../../shared/http/request-context.js';
import { toUserDto, userSchema } from '../users/index.js';
import { FACT_KEYS, FACT_VALUE_MAX_LENGTH } from './profile-facts.js';
import type { FactRecord, ProfileRecord } from './profiles.repository.js';
import type { ProfilesService } from './profiles.service.js';

const profileSchema = z
  .object({
    timezone: z.string(),
    phone: z.string().nullable(),
    preferred_channels: z.array(z.enum(NOTIFICATION_CHANNELS)),
    email_opt_in: z.boolean(),
    sms_opt_in: z.boolean(),
    personalization_opt_in: z.boolean(),
    updated_at: timestamp,
  })
  .meta({ id: 'MemberProfile' });

const meSchema = z
  .object({ user: userSchema, profile: profileSchema.nullable() })
  .meta({ id: 'Me' });

const factSchema = z
  .object({
    id: z.uuid(),
    key: z.enum(FACT_KEYS),
    value: z.string(),
    source: z.enum(RECORD_SOURCES),
    confidence: z.number(),
    expires_at: nullableTimestamp,
    updated_at: timestamp,
  })
  .meta({ id: 'ProfileFact' });

const factValue = z.string().trim().min(1).max(FACT_VALUE_MAX_LENGTH);

const toProfileDto = (profile: ProfileRecord): z.infer<typeof profileSchema> => ({
  timezone: profile.timezone,
  phone: profile.phone,
  preferred_channels: profile.preferredChannels,
  email_opt_in: profile.emailOptIn,
  sms_opt_in: profile.smsOptIn,
  personalization_opt_in: profile.personalizationOptIn,
  updated_at: iso(profile.updatedAt),
});

const toFactDto = (fact: FactRecord): z.infer<typeof factSchema> => ({
  id: fact.id,
  key: fact.factKey as z.infer<typeof factSchema>['key'],
  value: fact.factValue,
  source: fact.source,
  confidence: fact.confidence,
  expires_at: isoOrNull(fact.expiresAt),
  updated_at: iso(fact.updatedAt),
});

export const profilesRoutes: FastifyPluginAsyncZod<{ profiles: ProfilesService }> = async (
  app,
  { profiles },
) => {
  app.addHook('onRequest', app.authenticate);

  app.get(
    '/me',
    {
      schema: {
        tags: ['Account'],
        summary: "The signed-in user's account and member profile",
        response: { 200: meSchema, ...errorResponses },
      },
    },
    async (request) => {
      const { user, profile } = await profiles.getMe(contextOf(request));
      return { user: toUserDto(user), profile: profile ? toProfileDto(profile) : null };
    },
  );

  app.patch(
    '/me',
    {
      preHandler: app.authorize('member'),
      schema: {
        tags: ['Account'],
        summary: 'Update profile details, channels and consent settings',
        body: z
          .object({
            display_name: z.string().trim().min(1).max(80),
            timezone: z.string().max(64),
            phone: z
              .string()
              .regex(/^\+[1-9]\d{7,14}$/, 'Use international format, for example +15551234567')
              .nullable(),
            preferred_channels: z.array(z.enum(NOTIFICATION_CHANNELS)).min(1).max(2),
            email_opt_in: z.boolean(),
            sms_opt_in: z.boolean(),
            personalization_opt_in: z.boolean(),
          })
          .partial(),
        response: { 200: meSchema, ...errorResponses },
      },
    },
    async (request) => {
      const context = contextOf(request);
      const body = request.body;
      await profiles.update(context, {
        displayName: body.display_name,
        timezone: body.timezone,
        phone: body.phone,
        preferredChannels: body.preferred_channels,
        emailOptIn: body.email_opt_in,
        smsOptIn: body.sms_opt_in,
        personalizationOptIn: body.personalization_opt_in,
      });
      const { user, profile } = await profiles.getMe(context);
      return { user: toUserDto(user), profile: profile ? toProfileDto(profile) : null };
    },
  );

  const memberOnly = app.authorize('member');

  app.get(
    '/me/facts',
    {
      preHandler: memberOnly,
      schema: {
        tags: ['Account'],
        summary: 'Details AggiFlow remembers for personalisation',
        response: { 200: z.object({ data: z.array(factSchema) }), ...errorResponses },
      },
    },
    async (request) => ({ data: (await profiles.listFacts(contextOf(request))).map(toFactDto) }),
  );

  app.post(
    '/me/facts',
    {
      preHandler: memberOnly,
      schema: {
        tags: ['Account'],
        summary: 'Add or replace a remembered detail',
        body: z.object({ key: z.enum(FACT_KEYS), value: factValue }),
        response: { 201: factSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const fact = await profiles.addFact(contextOf(request), request.body.key, request.body.value);
      return reply.status(201).send(toFactDto(fact));
    },
  );

  app.patch(
    '/me/facts/:id',
    {
      preHandler: memberOnly,
      schema: {
        tags: ['Account'],
        summary: 'Correct a remembered detail',
        params: idParams,
        body: z.object({ value: factValue }),
        response: { 200: factSchema, ...errorResponses },
      },
    },
    async (request) =>
      toFactDto(
        await profiles.correctFact(contextOf(request), request.params.id, request.body.value),
      ),
  );

  app.delete(
    '/me/facts/:id',
    {
      preHandler: memberOnly,
      schema: {
        tags: ['Account'],
        summary: 'Delete a remembered detail',
        params: idParams,
        response: { 204: z.null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      await profiles.deleteFact(contextOf(request), request.params.id);
      return reply.status(204).send(null);
    },
  );
};
