import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OpenAIProvider } from '../../src/infrastructure/llm/openai-provider.js';
import { LlmProviderError, type LlmTurnRequest } from '../../src/infrastructure/llm/types.js';
import { PLAN_TOOL } from '../../src/modules/ai-orchestrator/index.js';
import { loadConfig } from '../../src/shared/config/env.js';

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

let server: Server;
let baseURL: string;
let handler: Handler;
let lastBody: Record<string, unknown>;

beforeAll(async () => {
  server = createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk: Buffer) => (raw += chunk.toString()));
    request.on('end', () => {
      lastBody = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      handler(request, response);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  lastBody = {};
});

function provider() {
  return new OpenAIProvider({ apiKey: 'test-key', model: 'gpt-6-luna', effort: 'low', baseURL });
}

function turn(overrides: Partial<LlmTurnRequest> = {}) {
  const deltas: string[] = [];
  const request: LlmTurnRequest = {
    system: 'You are the planner.',
    messages: [
      { role: 'user', content: 'Help me plan a doctor visit' },
      { role: 'system', content: 'Operator note: member prefers mornings' },
    ],
    tool: PLAN_TOOL,
    signal: new AbortController().signal,
    onTextDelta: (text) => deltas.push(text),
    ...overrides,
  };
  return { request, deltas };
}

function responseBody(fields: Record<string, unknown>) {
  return {
    id: 'resp_1',
    object: 'response',
    created_at: 0,
    model: 'gpt-6-luna-2026-10-01',
    status: 'completed',
    error: null,
    incomplete_details: null,
    output: [],
    usage: { input_tokens: 120, output_tokens: 45, total_tokens: 165 },
    ...fields,
  };
}

function message(...content: Array<Record<string, unknown>>) {
  return { type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content };
}

function functionCall(args: string) {
  return {
    type: 'function_call',
    id: 'fc_1',
    call_id: 'call_1',
    name: PLAN_TOOL.name,
    arguments: args,
    status: 'completed',
  };
}

/** Replies with a server-sent event stream, as the Responses API does with stream: true. */
function streamEvents(events: Array<Record<string, unknown>>, options: { hang?: boolean } = {}) {
  handler = (_request, response) => {
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    events.forEach((event, index) => {
      response.write(
        `event: ${String(event.type)}\ndata: ${JSON.stringify({ ...event, sequence_number: index })}\n\n`,
      );
    });
    if (!options.hang) response.end();
  };
}

function replyWithStatus(status: number) {
  handler = (_request, response) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: { message: 'nope', type: 'error', code: null } }));
  };
}

const plan = { reply_summary: 'ok' };

describe('OpenAIProvider', () => {
  it('streams text, returns the decoded tool call and sends a private, strict request', async () => {
    streamEvents([
      { type: 'response.output_text.delta', delta: 'Here is ', item_id: 'msg_1', output_index: 0 },
      { type: 'response.output_text.delta', delta: 'a plan.', item_id: 'msg_1', output_index: 0 },
      {
        type: 'response.completed',
        response: responseBody({
          output: [
            message({ type: 'output_text', text: 'Here is a plan.', annotations: [] }),
            functionCall(JSON.stringify(plan)),
          ],
        }),
      },
    ]);
    const { request, deltas } = turn();

    const result = await provider().generateTurn(request);

    expect(deltas).toEqual(['Here is ', 'a plan.']);
    expect(result).toEqual({
      text: 'Here is a plan.',
      toolInput: plan,
      stopReason: 'tool_use',
      usage: { inputTokens: 120, outputTokens: 45 },
      model: 'gpt-6-luna-2026-10-01',
    });
    expect(lastBody).toMatchObject({
      model: 'gpt-6-luna',
      instructions: 'You are the planner.',
      store: false,
      stream: true,
      tool_choice: 'required',
      parallel_tool_calls: false,
      reasoning: { effort: 'low' },
      tools: [{ type: 'function', name: PLAN_TOOL.name, strict: true }],
      input: [
        { role: 'user', content: 'Help me plan a doctor visit' },
        { role: 'developer', content: 'Operator note: member prefers mornings' },
      ],
    });
  });

  it('reports a plain reply as end_turn', async () => {
    streamEvents([
      {
        type: 'response.completed',
        response: responseBody({
          output: [message({ type: 'output_text', text: 'Hello.', annotations: [] })],
        }),
      },
    ]);

    const result = await provider().generateTurn(turn().request);

    expect(result.stopReason).toBe('end_turn');
    expect(result.toolInput).toBeNull();
  });

  it('drops a tool call cut off by the output limit', async () => {
    streamEvents([
      {
        type: 'response.incomplete',
        response: responseBody({
          status: 'incomplete',
          incomplete_details: { reason: 'max_output_tokens' },
          output: [functionCall('{"reply_sum')],
        }),
      },
    ]);

    const result = await provider().generateTurn(turn().request);

    expect(result.stopReason).toBe('max_tokens');
    expect(result.toolInput).toBeNull();
  });

  it('maps refusals and content filtering to refusal', async () => {
    streamEvents([
      {
        type: 'response.completed',
        response: responseBody({
          output: [message({ type: 'refusal', refusal: 'I cannot help with that.' })],
        }),
      },
    ]);
    expect((await provider().generateTurn(turn().request)).stopReason).toBe('refusal');

    streamEvents([
      {
        type: 'response.incomplete',
        response: responseBody({
          status: 'incomplete',
          incomplete_details: { reason: 'content_filter' },
        }),
      },
    ]);
    expect((await provider().generateTurn(turn().request)).stopReason).toBe('refusal');

    streamEvents([
      {
        type: 'response.failed',
        response: responseBody({
          status: 'failed',
          error: { code: 'bio_policy', message: 'declined' },
        }),
      },
    ]);
    expect((await provider().generateTurn(turn().request)).stopReason).toBe('refusal');
  });

  it('raises malformed_output when the tool arguments are not JSON', async () => {
    streamEvents([
      {
        type: 'response.completed',
        response: responseBody({ output: [functionCall('{not json')] }),
      },
    ]);

    await expect(provider().generateTurn(turn().request)).rejects.toMatchObject({
      code: 'malformed_output',
      retryable: true,
    });
  });

  it('treats a failed response as a retryable outage or a rejected request', async () => {
    streamEvents([
      {
        type: 'response.failed',
        response: responseBody({
          status: 'failed',
          error: { code: 'server_error', message: 'boom' },
        }),
      },
    ]);
    await expect(provider().generateTurn(turn().request)).rejects.toMatchObject({
      code: 'unavailable',
      retryable: true,
    });

    streamEvents([
      {
        type: 'response.failed',
        response: responseBody({
          status: 'failed',
          error: { code: 'invalid_prompt', message: 'bad prompt' },
        }),
      },
    ]);
    await expect(provider().generateTurn(turn().request)).rejects.toMatchObject({
      code: 'invalid_request',
      retryable: false,
    });
  });

  it('maps HTTP errors to provider error codes', async () => {
    const cases = [
      [429, 'rate_limited', true],
      [401, 'authentication', false],
      [400, 'invalid_request', false],
      [503, 'unavailable', true],
    ] as const;

    for (const [status, code, retryable] of cases) {
      replyWithStatus(status);
      const error = await provider()
        .generateTurn(turn().request)
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(LlmProviderError);
      expect(error).toMatchObject({ code, retryable });
    }
  });

  it('reports a timeout when the orchestrator aborts mid-stream', async () => {
    streamEvents(
      [{ type: 'response.output_text.delta', delta: 'Thinking', item_id: 'm', output_index: 0 }],
      { hang: true },
    );
    const controller = new AbortController();
    const { request } = turn({
      signal: controller.signal,
      onTextDelta: () => controller.abort(),
    });

    await expect(provider().generateTurn(request)).rejects.toMatchObject({
      code: 'timeout',
      retryable: true,
    });
  });
});

describe('LLM configuration', () => {
  const base = {
    DATABASE_URL: 'postgres://localhost/test',
    REDIS_URL: 'redis://localhost',
    SMS_WEBHOOK_SECRET: 'a-sufficiently-long-secret',
  };

  it('defaults the model per provider and uses the matching key', () => {
    const openai = loadConfig({ ...base, LLM_PROVIDER: 'openai', OPENAI_API_KEY: 'sk-test' });
    expect(openai.llm).toMatchObject({
      provider: 'openai',
      model: 'gpt-6-luna',
      apiKey: 'sk-test',
    });

    const anthropic = loadConfig({
      ...base,
      LLM_PROVIDER: 'anthropic',
      ANTHROPIC_API_KEY: 'sk-ant-test',
      LLM_MODEL: '',
    });
    expect(anthropic.llm).toMatchObject({ model: 'claude-opus-5-5', apiKey: 'sk-ant-test' });

    const pinned = loadConfig({
      ...base,
      LLM_PROVIDER: 'openai',
      OPENAI_API_KEY: 'sk-test',
      LLM_MODEL: 'gpt-6.2-sol',
    });
    expect(pinned.llm.model).toBe('gpt-6.2-sol');
  });

  it('requires an OpenAI key when the provider is openai', () => {
    expect(() => loadConfig({ ...base, LLM_PROVIDER: 'openai' })).toThrow(/OPENAI_API_KEY/);
  });
});
