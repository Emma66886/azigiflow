import Anthropic from '@anthropic-ai/sdk';
import {
  LlmProviderError,
  type LlmProvider,
  type LlmStopReason,
  type LlmTurnRequest,
  type LlmTurnResult,
} from './types.js';

export interface AnthropicProviderOptions {
  apiKey: string;
  model: string;
  effort: 'low' | 'medium' | 'high';
}

const MAX_OUTPUT_TOKENS = 16_000;

/**
 * Streams the member-facing reply as text, then reads the structured plan from
 * a single tool call. The tool is never "executed" here: its input is returned
 * raw so the orchestrator can validate it like any other untrusted payload.
 */
export class AnthropicProvider implements LlmProvider {
  readonly name = 'anthropic';
  private readonly client: Anthropic;

  constructor(private readonly options: AnthropicProviderOptions) {
    // Retries are owned by the orchestrator so attempts are counted and bounded in one place.
    this.client = new Anthropic({ apiKey: options.apiKey, maxRetries: 0 });
  }

  get model() {
    return this.options.model;
  }

  async generateTurn(request: LlmTurnRequest): Promise<LlmTurnResult> {
    try {
      const stream = this.client.beta.messages.stream(
        {
          model: this.options.model,
          max_tokens: MAX_OUTPUT_TOKENS,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort: this.options.effort },
          system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
          messages: request.messages.map((message) => ({
            role: message.role,
            content: message.content,
          })),
          tools: [
            {
              name: request.tool.name,
              description: request.tool.description,
              input_schema: request.tool.inputSchema as Anthropic.Beta.BetaTool.InputSchema,
              strict: true,
              eager_input_streaming: true,
            },
          ],
          tool_choice: { type: 'auto', disable_parallel_tool_use: true },
        },
        { signal: request.signal },
      );

      stream.on('text', (delta) => request.onTextDelta(delta));
      const message = await stream.finalMessage();

      const text = message.content
        .flatMap((block) => (block.type === 'text' ? [block.text] : []))
        .join('')
        .trim();
      const toolUse = message.content.find(
        (block) => block.type === 'tool_use' && block.name === request.tool.name,
      );

      return {
        text,
        toolInput: toolUse && toolUse.type === 'tool_use' ? toolUse.input : null,
        stopReason: mapStopReason(message.stop_reason),
        usage: {
          inputTokens:
            message.usage.input_tokens +
            (message.usage.cache_read_input_tokens ?? 0) +
            (message.usage.cache_creation_input_tokens ?? 0),
          outputTokens: message.usage.output_tokens,
        },
        model: message.model,
      };
    } catch (error) {
      throw toProviderError(error);
    }
  }
}

function mapStopReason(reason: string | null): LlmStopReason {
  switch (reason) {
    case 'end_turn':
    case 'tool_use':
    case 'max_tokens':
    case 'refusal':
      return reason;
    default:
      return 'other';
  }
}

function toProviderError(error: unknown): LlmProviderError {
  if (error instanceof LlmProviderError) return error;

  // The orchestrator is the only caller that aborts, and it does so on timeout.
  if (error instanceof Anthropic.APIUserAbortError) {
    return new LlmProviderError('timeout', 'The model did not respond in time', true, {
      cause: error,
    });
  }
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return new LlmProviderError('timeout', 'Connection to the model timed out', true, {
      cause: error,
    });
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new LlmProviderError('rate_limited', 'Model provider rate limit reached', true, {
      cause: error,
    });
  }
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError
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
    error instanceof Anthropic.BadRequestError ||
    error instanceof Anthropic.NotFoundError ||
    error instanceof Anthropic.UnprocessableEntityError
  ) {
    return new LlmProviderError('invalid_request', 'Model provider rejected the request', false, {
      cause: error,
    });
  }
  if (error instanceof Anthropic.InternalServerError) {
    return new LlmProviderError('unavailable', 'Model provider is unavailable', true, {
      cause: error,
    });
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new LlmProviderError('unavailable', 'Could not reach the model provider', true, {
      cause: error,
    });
  }
  if (error instanceof Anthropic.APIError) {
    const retryable = typeof error.status === 'number' && error.status >= 500;
    return new LlmProviderError('unavailable', 'Model provider returned an error', retryable, {
      cause: error,
    });
  }
  // With eager input streaming the SDK raises a plain error when tool JSON cannot be parsed.
  return new LlmProviderError('malformed_output', 'Model returned unparseable output', true, {
    cause: error,
  });
}
