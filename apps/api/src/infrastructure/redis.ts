import { Redis } from 'ioredis';

/**
 * BullMQ requires `maxRetriesPerRequest: null` so blocking commands survive
 * reconnects. Request-path clients fail fast instead, so a Redis outage
 * degrades rate limiting and fault injection rather than stalling requests.
 */
export function createRedis(url: string, purpose: 'queue' | 'request'): Redis {
  if (purpose === 'queue') {
    return new Redis(url, { maxRetriesPerRequest: null });
  }
  return new Redis(url, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 2_000,
  });
}

export type { Redis };
