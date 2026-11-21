import type { Redis } from 'ioredis';

export const FAULT_TARGETS = ['llm', 'email', 'sms'] as const;
export type FaultTarget = (typeof FAULT_TARGETS)[number];

export const FAULT_MODES = ['unavailable', 'timeout', 'malformed'] as const;
export type FaultMode = (typeof FAULT_MODES)[number];

export const SUPPORTED_MODES: Record<FaultTarget, readonly FaultMode[]> = {
  llm: ['unavailable', 'timeout', 'malformed'],
  email: ['unavailable'],
  sms: ['unavailable'],
};

export interface FaultState {
  target: FaultTarget;
  mode: FaultMode;
  remaining: number;
}

/**
 * Deliberate, bounded failures for demonstrating retries and dead-lettering.
 * Each armed fault fires a fixed number of times and then disarms itself.
 */
export interface FaultInjector {
  readonly enabled: boolean;
  take(target: FaultTarget): Promise<FaultMode | null>;
  arm(target: FaultTarget, mode: FaultMode, count: number): Promise<void>;
  clear(target: FaultTarget): Promise<void>;
  list(): Promise<FaultState[]>;
}

const TAKE_SCRIPT = `
local remaining = tonumber(redis.call('HGET', KEYS[1], 'remaining') or '0')
if remaining <= 0 then return false end
redis.call('HINCRBY', KEYS[1], 'remaining', -1)
return redis.call('HGET', KEYS[1], 'mode')
`;

const FAULT_TTL_SECONDS = 60 * 60;

export class RedisFaultInjector implements FaultInjector {
  readonly enabled = true;

  constructor(
    private readonly redis: Redis,
    private readonly prefix: string,
  ) {}

  private key(target: FaultTarget) {
    return `${this.prefix}:faults:${target}`;
  }

  async take(target: FaultTarget): Promise<FaultMode | null> {
    try {
      const mode = await this.redis.eval(TAKE_SCRIPT, 1, this.key(target));
      return typeof mode === 'string' ? (mode as FaultMode) : null;
    } catch {
      // Fault injection must never cause a real failure of its own.
      return null;
    }
  }

  async arm(target: FaultTarget, mode: FaultMode, count: number) {
    await this.redis
      .multi()
      .hset(this.key(target), { mode, remaining: count })
      .expire(this.key(target), FAULT_TTL_SECONDS)
      .exec();
  }

  async clear(target: FaultTarget) {
    await this.redis.del(this.key(target));
  }

  async list(): Promise<FaultState[]> {
    const states: FaultState[] = [];
    for (const target of FAULT_TARGETS) {
      const value = await this.redis.hgetall(this.key(target));
      const remaining = Number(value.remaining ?? 0);
      if (value.mode && remaining > 0) {
        states.push({ target, mode: value.mode as FaultMode, remaining });
      }
    }
    return states;
  }
}

export class InMemoryFaultInjector implements FaultInjector {
  readonly enabled = true;
  private readonly faults = new Map<FaultTarget, { mode: FaultMode; remaining: number }>();

  async take(target: FaultTarget) {
    const fault = this.faults.get(target);
    if (!fault || fault.remaining <= 0) return null;
    fault.remaining -= 1;
    return fault.mode;
  }

  async arm(target: FaultTarget, mode: FaultMode, count: number) {
    this.faults.set(target, { mode, remaining: count });
  }

  async clear(target: FaultTarget) {
    this.faults.delete(target);
  }

  async list() {
    return [...this.faults.entries()]
      .filter(([, fault]) => fault.remaining > 0)
      .map(([target, fault]) => ({ target, ...fault }));
  }
}

export const disabledFaultInjector: FaultInjector = {
  enabled: false,
  take: async () => null,
  arm: async () => {
    throw new Error('Fault injection is disabled');
  },
  clear: async () => undefined,
  list: async () => [],
};
