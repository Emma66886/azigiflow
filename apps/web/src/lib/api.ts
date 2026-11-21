/** Same-origin by default; Next.js proxies /api to the backend (see next.config.ts). */
export const API_URL = process.env.NEXT_PUBLIC_API_URL || '/api';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId: string | null,
    readonly details: { field: string; message: string }[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }

  fieldError(field: string) {
    return this.details.find((detail) => detail.field === field)?.message;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export async function toApiError(response: Response): Promise<ApiError> {
  const requestId = response.headers.get('x-request-id');
  try {
    const { error } = (await response.json()) as {
      error: { code: string; message: string; details?: { field: string; message: string }[] };
    };
    return new ApiError(response.status, error.code, error.message, requestId, error.details);
  } catch {
    return new ApiError(
      response.status,
      'unexpected_response',
      'Something went wrong. Please try again.',
      requestId,
    );
  }
}

/** Session auth rides on an httpOnly cookie, so every call includes credentials. */
export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'include',
      signal: options.signal,
    });
  } catch {
    throw new ApiError(
      0,
      'network_error',
      'We could not reach AggiFlow. Check your connection and try again.',
      null,
    );
  }

  if (!response.ok) throw await toApiError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const newIdempotencyKey = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
