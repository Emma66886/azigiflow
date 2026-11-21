import OpenAI from 'openai';
import type {
  Response,
  ResponseError,
  ResponseInputItem,
} from 'openai/resources/responses/responses';
import {
  LlmProviderError,
  type LlmMessage,
  type LlmProvider,
  type LlmStopReason,
  type LlmTurnRequest,
  type LlmTurnResult,
} from './types.js';

export interface OpenAIProviderOptions {
  apiKey: string;
  model: string;
  effort: 'low' | 'medium' | 'high';
  /** Overrides the API endpoint, for a gateway or proxy. Defaults to the SDK's. */
  baseURL?: string;
}

const MAX_OUTPUT_TOKENS = 16_000;

/** Response failure codes that mean the model declined, not that the service broke. */
const POLICY_FAILURES = new Set<ResponseError['code']>([
  'bio_policy',
  'misalignment_policy_violation',
]);

function isPolicyFailure(response: Response): boolean {
  return response.error ? POLICY_FAILURES.has(response.error.code) : false;
}

/**
 * Same contract as the Anthropic provider, over the OpenAI Responses API: the
 * reply streams as text and the plan arrives as one strict function call. The
 * call's arguments are decoded but not checked here; the orchestrator
 * validates them like any other untrusted payload.
 */
export class OpenAIProvider implements LlmProvider {
  readonly name = 'openai';
  private readonly client: OpenAI;

  constructor(private readonly options: OpenAIProviderOptions) {
    // Retries are owned by the orchestrator so attempts are counted and bounded in one place.
    this.client = new OpenAI({ apiKey: options.apiKey, baseURL: options.baseURL, maxRetries: 0 });
  }

  get model() {
    return this.options.model;
  }

  async generateTurn(request: LlmTurnRequest): Promise<LlmTurnResult> {
    let response: Response | undefined;
    try {
      const stream = await this.client.responses.create(
        {
          model: this.options.model,
          instructions: request.system,
          input: request.messages.map(toInputItem),
          tools: [
            {
              type: 'function',
              name: request.tool.name,
              description: request.tool.description,
              parameters: request.tool.inputSchema,
              strict: true,
            },
          ],
          // The contract is one call per turn. With 'auto', GPT-6 Luna often answers in prose
          // alone; 'required' still lets it write the reply before the call.
          tool_choice: 'required',
          parallel_tool_calls: false,
          reasoning: { effort: this.options.effort },
          max_output_tokens: MAX_OUTPUT_TOKENS,
          // Conversations hold personal details; nothing is kept on the provider side.
          store: false,
          stream: true,
        },
        { signal: request.signal },
      );

      for await (const event of stream) {
        switch (event.type) {
          case 'response.output_text.delta':
            request.onTextDelta(event.delta);
            break;
          case 'response.completed':
          case 'response.incomplete':
          case 'response.failed':
            response = event.response;
            break;
        }
      }
    } catch (error) {
      throw toProviderError(error);
    }

    // The SDK ends an aborted stream quietly instead of throwing.
    if (request.signal.aborted) {
      throw new LlmProviderError('timeout', 'The model did not respond in time', true);
    }
    if (!response) {
      throw new LlmProviderError('unavailable', 'The model stream ended early', true);
    }
    if (response.status === 'failed' && !isPolicyFailure(response)) {
      throw failureToProviderError(response.error);
    }
    return readResponse(response, request.tool.name);
  }
}

function toInputItem(message: LlmMessage): ResponseInputItem {
  // Operator notes travel as developer messages, which rank above user input.
  return {
    role: message.role === 'system' ? 'developer' : message.role,
    content: message.content,
  };
}

function readResponse(response: Response, toolName: string): LlmTurnResult {
  const text: string[] = [];
  let refused = false;
  let toolArguments: string | undefined;

  for (const item of response.output) {
    if (item.type === 'message') {
      for (const part of item.content) {
        if (part.type === 'output_text') text.push(part.text);
        else if (part.type === 'refusal') refused = true;
      }
    } else if (item.type === 'function_call' && item.name === toolName) {
      toolArguments = item.arguments;
    }
  }

  const stopReason = mapStopReason(response, refused, toolArguments !== undefined);
  return {
    text: text.join('').trim(),
    // Arguments cut off by the token limit are not worth parsing.
    toolInput:
      toolArguments !== undefined && response.status === 'completed'
        ? parseArguments(toolArguments)
        : null,
    stopReason,
    usage: {
      inputTokens: response.usage?.input_tokens ?? 0,
      outputTokens: response.usage?.output_tokens ?? 0,
    },
    model: response.model,
  };
}

function mapStopReason(response: Response, refused: boolean, calledTool: boolean): LlmStopReason {
  if (refused || isPolicyFailure(response)) return 'refusal';
  if (response.status === 'incomplete') {
    switch (response.incomplete_details?.reason) {
      case 'max_output_tokens':
        return 'max_tokens';
      case 'content_filter':
        return 'refusal';
      default:
        return 'other';
    }
  }
  if (response.status === 'completed') return calledTool ? 'tool_use' : 'end_turn';
  return 'other';
}

function parseArguments(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new LlmProviderError('malformed_output', 'Model returned unparseable output', true, {
      cause: error,
    });
  }
}

function failureToProviderError(error: ResponseError | null | undefined): LlmProviderError {
  if (!error) {
    return new LlmProviderError('unavailable', 'Model provider failed the request', true);
  }
  switch (error.code) {
    case 'rate_limit_exceeded':
      return new LlmProviderError('rate_limited', 'Model provider rate limit reached', true);
    case 'server_error':
      return new LlmProviderError('unavailable', 'Model provider failed the request', true);
    default:
      return new LlmProviderError(
        'invalid_request',
        `Model provider rejected the request (${error.code})`,
        false,
      );
  }
}

function toProviderError(error: unknown): LlmProviderError {
  if (error instanceof LlmProviderError) return error;

  // The orchestrator is the only caller that aborts, and it does so on timeout.
  if (error instanceof OpenAI.APIUserAbortError) {
    return new LlmProviderError('timeout', 'The model did not respond in time', true, {
      cause: error,
    });
  }
  if (error instanceof OpenAI.APIConnectionTimeoutError) {
    return new LlmProviderError('timeout', 'Connection to the model timed out', true, {
      cause: error,
    });
  }
  if (error instanceof OpenAI.RateLimitError) {
    return new LlmProviderError('rate_limited', 'Model provider rate limit reached', true, {
      cause: error,
    });
  }
  if (
    error instanceof OpenAI.AuthenticationError ||
    error instanceof OpenAI.PermissionDeniedError
  ) {
    return new LlmProviderError(
      'authentication',
      'Model provider rejected the credentials',
      false,
      {
        cause: error,
      },
    );
  }
  if (
    error instanceof OpenAI.BadRequestError ||
    error instanceof OpenAI.NotFoundError ||
    error instanceof OpenAI.UnprocessableEntityError
  ) {
    return new LlmProviderError('invalid_request', 'Model provider rejected the request', false, {
      cause: error,
    });
  }
  if (error instanceof OpenAI.InternalServerError) {
    return new LlmProviderError('unavailable', 'Model provider is unavailable', true, {
      cause: error,
    });
  }
  if (error instanceof OpenAI.APIConnectionError) {
    return new LlmProviderError('unavailable', 'Could not reach the model provider', true, {
      cause: error,
    });
  }
  if (error instanceof OpenAI.APIError) {
    // Errors sent inside an open stream carry no HTTP status; treat them as transient.
    const retryable = error.status === undefined || error.status >= 500;
    return new LlmProviderError('unavailable', 'Model provider returned an error', retryable, {
      cause: error,
    });
  }
  return new LlmProviderError('malformed_output', 'Model returned unparseable output', true, {
    cause: error,
  });
}
