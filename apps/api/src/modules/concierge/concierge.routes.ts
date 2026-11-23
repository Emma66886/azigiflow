import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  CASE_NOTE_TYPES,
  CASE_PRIORITIES,
  CASE_REASONS,
  CASE_SOURCES,
  CASE_STATUSES,
} from '../../shared/domain.js';
import {
  errorResponses,
  idempotencyHeaders,
  idParams,
  iso,
  isoOrNull,
  nullableTimestamp,
  timestamp,
} from '../../shared/http/schemas.js';
import { contextOf } from '../../shared/http/request-context.js';
import { SseStream } from '../../shared/http/sse.js';
import { messageSchema, toMessageDto } from '../conversations/index.js';
import type { UsersService } from '../users/index.js';
import type { CaseChangeFeed } from './case-changes.js';
import { ACTIVE_CASE_STATUSES } from './case-state.js';
import type { CaseRecord } from './concierge.repository.js';
import type { ConciergeService, MemberThreadEntry } from './concierge.service.js';

const caseCore = {
  id: z.uuid(),
  conversation_id: z.uuid().nullable(),
  reason: z.enum(CASE_REASONS),
  priority: z.enum(CASE_PRIORITIES),
  status: z.enum(CASE_STATUSES),
  source: z.enum(CASE_SOURCES),
  created_at: timestamp,
  updated_at: timestamp,
  resolved_at: nullableTimestamp,
};

/** Members see a plain-language title, never the summary written for staff. */
const memberCaseFields = {
  ...caseCore,
  title: z.string(),
  your_request: z
    .string()
    .nullable()
    .describe("The member's own words, when they opened the request themselves"),
};

export const memberCaseSchema = z.object(memberCaseFields).meta({ id: 'HelpRequest' });

const staffCaseCore = { ...caseCore, summary: z.string() };
const staffCaseSummarySchema = z.object(staffCaseCore).meta({ id: 'ConciergeCaseSummary' });

const threadEntrySchema = z
  .object({
    id: z.uuid(),
    from: z.enum(['member', 'concierge']),
    author_name: z
      .string()
      .nullable()
      .describe("The concierge's name; null on the member's own messages"),
    body: z.string(),
    created_at: timestamp,
  })
  .meta({ id: 'HelpRequestMessage' });

const memberCaseDetailSchema = z
  .object({
    ...memberCaseFields,
    assignee_name: z.string().nullable(),
    can_reply: z.boolean().describe('False once the request is resolved or closed'),
    messages: z.array(threadEntrySchema).describe('Messages with the concierge, oldest first'),
  })
  .meta({ id: 'HelpRequestDetail' });

const staffCaseSchema = z
  .object({
    ...staffCaseCore,
    member_name: z.string(),
    assignee: z.object({ id: z.uuid(), display_name: z.string() }).nullable(),
    first_response_at: nullableTimestamp,
  })
  .meta({ id: 'ConciergeCase' });

const noteSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(CASE_NOTE_TYPES),
    body: z.string(),
    author_name: z.string().nullable(),
    created_at: timestamp,
  })
  .meta({ id: 'CaseNote' });

const staffCaseDetailSchema = z
  .object({
    ...staffCaseCore,
    member: z.object({ display_name: z.string(), timezone: z.string() }),
    assignee: z.object({ id: z.uuid(), display_name: z.string() }).nullable(),
    first_response_at: nullableTimestamp,
    context_available: z.boolean(),
    messages: z.array(messageSchema).nullable(),
    notes: z.array(noteSchema),
  })
  .meta({ id: 'ConciergeCaseDetail' });

const MEMBER_TITLES: Record<CaseRecord['reason'], string> = {
  member_request: 'You asked to talk with a person',
  sensitive_topic: 'A person will help with your question',
  crisis: 'Our team has been asked to contact you urgently',
  complex_coordination: 'Help arranging something for you',
  unsupported_request: 'A person will follow up on your request',
};

const toCaseCore = (record: CaseRecord) => ({
  id: record.id,
  conversation_id: record.conversationId,
  reason: record.reason,
  priority: record.priority,
  status: record.status,
  source: record.source,
  created_at: iso(record.createdAt),
  updated_at: iso(record.updatedAt),
  resolved_at: isoOrNull(record.resolvedAt),
});

export const toMemberCaseDto = (record: CaseRecord): z.infer<typeof memberCaseSchema> => ({
  ...toCaseCore(record),
  title: MEMBER_TITLES[record.reason],
  your_request: record.source === 'member' ? record.summary : null,
});

const toThreadEntryDto = (entry: MemberThreadEntry): z.infer<typeof threadEntrySchema> => ({
  id: entry.note.id,
  from: entry.from,
  author_name: entry.authorName,
  body: entry.note.body,
  created_at: iso(entry.note.createdAt),
});

const toStaffCaseCore = (record: CaseRecord) => ({
  ...toCaseCore(record),
  summary: record.summary,
});

const STREAM_RETRY_MS = 3_000;

const eventStreamDescription = (
  audience: string,
) => `Server-Sent Events that announce changes to ${audience}. Events carry ids only; fetch the case to see what changed.

- \`ready\`: the stream is live. Refetch now: any change committed after this event is announced.
- \`case.changed\`: \`{ "case_id": "..." }\`

The server ends the stream if it can no longer guarantee delivery. Reconnect and refetch when that happens.`;

export interface ConciergeRoutesOptions {
  concierge: ConciergeService;
  changes: CaseChangeFeed;
  users: UsersService;
}

export const conciergeRoutes: FastifyPluginAsyncZod<ConciergeRoutesOptions> = async (
  app,
  { concierge, changes, users },
) => {
  app.addHook('onRequest', app.authenticate);
  const member = app.authorize('member');
  const staff = app.authorize('concierge', 'admin');

  // Event streams stay open indefinitely, so end them before the server waits for open requests.
  const streams = new Set<SseStream>();
  app.addHook('preClose', async () => {
    for (const stream of streams) stream.end();
  });

  const streamCaseChanges = async (request: FastifyRequest, reply: FastifyReply) => {
    const { actor } = contextOf(request);
    let stream: SseStream | null = null;
    // Subscribing before the stream opens means `ready` is only sent once delivery is guaranteed.
    const subscription = await changes.subscribe(actor, {
      onChange: (caseId) => stream?.send('case.changed', { case_id: caseId }),
      onInterrupted: () => stream?.end(),
    });
    const opened = new SseStream(reply);
    stream = opened;
    streams.add(opened);
    opened.onClose(() => {
      subscription.close();
      streams.delete(opened);
    });
    opened.retryAfter(STREAM_RETRY_MS);
    opened.send('ready', {});
  };

  app.post(
    '/concierge-cases',
    {
      preHandler: member,
      schema: {
        tags: ['Help requests'],
        summary: 'Ask for help from a human concierge',
        description:
          'Send an Idempotency-Key header to make retries safe. A replayed request returns the original case with status 200.',
        headers: idempotencyHeaders,
        body: z.object({
          conversation_id: z.uuid().nullable().default(null),
          message: z.string().trim().min(3).max(1000),
        }),
        response: { 200: memberCaseSchema, 201: memberCaseSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const result = await concierge.requestHelp(contextOf(request), {
        conversationId: request.body.conversation_id,
        message: request.body.message,
        idempotencyKey: request.headers['idempotency-key'] ?? null,
      });
      if (!result.created) reply.header('idempotent-replayed', 'true');
      return reply.status(result.created ? 201 : 200).send(toMemberCaseDto(result.case));
    },
  );

  app.get(
    '/concierge-cases',
    {
      preHandler: member,
      schema: {
        tags: ['Help requests'],
        summary: "The member's help requests",
        response: { 200: z.object({ data: z.array(memberCaseSchema) }), ...errorResponses },
      },
    },
    async (request) => ({
      data: (await concierge.listForMember(contextOf(request))).map(toMemberCaseDto),
    }),
  );

  app.get(
    '/concierge-cases/events',
    {
      preHandler: member,
      schema: {
        tags: ['Help requests'],
        summary: "Live updates to the member's help requests",
        description: eventStreamDescription("the signed-in member's help requests"),
        response: errorResponses,
      },
    },
    streamCaseChanges,
  );

  app.get(
    '/concierge-cases/:id',
    {
      preHandler: member,
      schema: {
        tags: ['Help requests'],
        summary: 'A help request with the updates shared with the member',
        params: idParams,
        response: { 200: memberCaseDetailSchema, ...errorResponses },
      },
    },
    async (request) => {
      const detail = await concierge.getForMember(contextOf(request), request.params.id);
      return {
        ...toMemberCaseDto(detail.case),
        assignee_name: detail.assigneeName,
        can_reply: ACTIVE_CASE_STATUSES.includes(detail.case.status),
        messages: detail.thread.map(toThreadEntryDto),
      };
    },
  );

  app.post(
    '/concierge-cases/:id/replies',
    {
      preHandler: member,
      schema: {
        tags: ['Help requests'],
        summary: 'Reply to your concierge',
        description:
          'Adds a message to an open help request. If the concierge was waiting on the member, the request moves back to in progress. Send an Idempotency-Key header to make retries safe; a replayed request returns the original message with status 200.',
        params: idParams,
        headers: idempotencyHeaders,
        body: z.object({ body: z.string().trim().min(1).max(2000) }),
        response: { 200: threadEntrySchema, 201: threadEntrySchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const result = await concierge.replyAsMember(contextOf(request), request.params.id, {
        body: request.body.body,
        idempotencyKey: request.headers['idempotency-key'] ?? null,
      });
      if (!result.created) reply.header('idempotent-replayed', 'true');
      return reply.status(result.created ? 201 : 200).send(toThreadEntryDto(result.entry));
    },
  );

  app.get(
    '/concierge/events',
    {
      preHandler: staff,
      schema: {
        tags: ['Concierge'],
        summary: 'Live updates to the queue and your cases',
        description: eventStreamDescription(
          'the unclaimed queue and to cases assigned to the signed-in concierge (every case for administrators)',
        ),
        response: errorResponses,
      },
    },
    streamCaseChanges,
  );

  app.get(
    '/concierge/cases',
    {
      preHandler: staff,
      schema: {
        tags: ['Concierge'],
        summary: 'Cases available to the signed-in concierge',
        description:
          '`queue` lists open, unclaimed cases. `mine` lists cases assigned to you. `all` is limited to administrators.',
        querystring: z.object({
          view: z.enum(['queue', 'mine', 'all']).default('queue'),
          status: z.enum(CASE_STATUSES).optional(),
        }),
        response: { 200: z.object({ data: z.array(staffCaseSchema) }), ...errorResponses },
      },
    },
    async (request) => {
      const context = contextOf(request);
      const records = await concierge.listForStaff(
        context,
        request.query.view,
        request.query.status ? [request.query.status] : undefined,
      );
      const people = await users.findManyByIds([
        ...new Set(
          records.flatMap((record) => [
            record.memberId,
            ...(record.assignedTo ? [record.assignedTo] : []),
          ]),
        ),
      ]);
      const names = new Map(people.map((person) => [person.id, person.displayName]));
      return {
        data: records.map((record) => ({
          ...toStaffCaseCore(record),
          member_name: names.get(record.memberId) ?? 'Unknown member',
          assignee: record.assignedTo
            ? { id: record.assignedTo, display_name: names.get(record.assignedTo) ?? 'Unknown' }
            : null,
          first_response_at: isoOrNull(record.firstResponseAt),
        })),
      };
    },
  );

  app.get(
    '/concierge/cases/:id',
    {
      preHandler: staff,
      schema: {
        tags: ['Concierge'],
        summary: 'Case detail; conversation context is shown only to the assigned concierge',
        params: idParams,
        response: { 200: staffCaseDetailSchema, ...errorResponses },
      },
    },
    async (request) => {
      const detail = await concierge.getForStaff(contextOf(request), request.params.id);
      return {
        ...toStaffCaseCore(detail.case),
        member: { display_name: detail.member.displayName, timezone: detail.member.timezone },
        assignee: detail.assignee
          ? { id: detail.assignee.id, display_name: detail.assignee.displayName }
          : null,
        first_response_at: isoOrNull(detail.case.firstResponseAt),
        context_available: detail.contextAvailable,
        messages: detail.messages ? detail.messages.map(toMessageDto) : null,
        notes: detail.notes.map((note) => ({
          id: note.id,
          type: note.noteType,
          body: note.body,
          author_name: note.authorName,
          created_at: iso(note.createdAt),
        })),
      };
    },
  );

  app.patch(
    '/concierge/cases/:id',
    {
      preHandler: staff,
      schema: {
        tags: ['Concierge'],
        summary: 'Claim, release, assign or update a case',
        params: idParams,
        body: z
          .object({
            action: z.enum(['claim', 'release']),
            status: z.enum(CASE_STATUSES),
            priority: z.enum(CASE_PRIORITIES),
            assignee_id: z.uuid(),
          })
          .partial()
          .refine((body) => Object.keys(body).length > 0, 'Provide at least one change'),
        response: { 200: staffCaseSummarySchema, ...errorResponses },
      },
    },
    async (request) => {
      const record = await concierge.updateForStaff(contextOf(request), request.params.id, {
        action: request.body.action,
        status: request.body.status,
        priority: request.body.priority,
        assigneeId: request.body.assignee_id,
      });
      return toStaffCaseCore(record);
    },
  );

  app.post(
    '/concierge/cases/:id/notes',
    {
      preHandler: staff,
      schema: {
        tags: ['Concierge'],
        summary: 'Add an internal note, or an update the member will see',
        params: idParams,
        body: z.object({
          type: z.enum(['internal', 'member_update']),
          body: z.string().trim().min(1).max(2000),
        }),
        response: { 201: noteSchema, ...errorResponses },
      },
    },
    async (request, reply) => {
      const context = contextOf(request);
      const note = await concierge.addNote(
        context,
        request.params.id,
        request.body.type,
        request.body.body,
      );
      const author = await users.findById(context.actor.userId);
      return reply.status(201).send({
        id: note.id,
        type: note.noteType,
        body: note.body,
        author_name: author?.displayName ?? null,
        created_at: iso(note.createdAt),
      });
    },
  );
};
