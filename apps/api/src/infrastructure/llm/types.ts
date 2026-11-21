export interface LlmMessage {
  /** `system` entries are operator notes placed after the member turn they apply to. */
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface LlmToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface LlmTurnRequest {
  system: string;
  messages: LlmMessage[];
  tool: LlmToolSpec;
  signal: AbortSignal;
  onTextDelta(text: string): void;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
}

export type LlmStopReason = 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal' | 'other';

export interface LlmTurnResult {
  text: string;
  /** Raw, unvalidated tool input. The caller owns validation. */
  toolInput: unknown;
  stopReason: LlmStopReason;
  usage: LlmUsage;
  /** The model that actually served the turn, which may differ after a fallback. */
  model: string;
}

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  generateTurn(request: LlmTurnRequest): Promise<LlmTurnResult>;
}

export type LlmErrorCode =
  | 'timeout'
  | 'rate_limited'
  | 'unavailable'
  | 'authentication'
  | 'invalid_request'
  | 'malformed_output';

export class LlmProviderError extends Error {
  override name = 'LlmProviderError';

  constructor(
    readonly code: LlmErrorCode,
    message: string,
    readonly retryable: boolean,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

export function asLlmProviderError(error: unknown): LlmProviderError {
  if (error instanceof LlmProviderError) return error;
  return new LlmProviderError('unavailable', 'Unexpected provider failure', false, {
    cause: error,
  });
}
