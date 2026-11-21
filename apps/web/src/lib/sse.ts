import { API_URL, ApiError, toApiError } from './api';
import type { Message, TurnResult } from './types';

export interface TurnHandlers {
  onAccepted(message: Message): void;
  onDelta(text: string): void;
}

function parseBlock(block: string): { event: string; data: string } | null {
  let event = 'message';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith(':')) continue;
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }
  return data.length > 0 ? { event, data: data.join('\n') } : null;
}

/**
 * Sends a message and reads the Server-Sent Events response. Uses fetch rather
 * than EventSource because the request is a POST with a JSON body.
 */
export async function streamTurn(
  conversationId: string,
  content: string,
  idempotencyKey: string,
  handlers: TurnHandlers,
  signal?: AbortSignal,
): Promise<TurnResult> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/v1/conversations/${conversationId}/messages`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'text/event-stream',
        'content-type': 'application/json',
        'idempotency-key': idempotencyKey,
      },
      body: JSON.stringify({ content }),
      signal,
    });
  } catch {
    throw new ApiError(
      0,
      'network_error',
      'We could not reach AggiFlow. Check your connection and try again.',
      null,
    );
  }
  if (!response.ok || !response.body) throw await toApiError(response);

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;

    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1) {
      const parsed = parseBlock(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf('\n\n');
      if (!parsed) continue;

      const payload = JSON.parse(parsed.data);
      if (parsed.event === 'message.accepted') handlers.onAccepted(payload.message);
      else if (parsed.event === 'assistant.delta') handlers.onDelta(payload.text);
      else if (parsed.event === 'assistant.completed') return payload as TurnResult;
      else if (parsed.event === 'error') {
        throw new ApiError(503, payload.code, payload.message, payload.request_id ?? null);
      }
    }
  }
  throw new ApiError(
    0,
    'stream_interrupted',
    'The connection closed before the reply finished. Your message was saved.',
    null,
  );
}
