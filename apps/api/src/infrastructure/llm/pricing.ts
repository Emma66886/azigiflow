import type { LlmUsage } from './types.js';

/** List prices in USD per million tokens. Used for estimates only. */
const PRICE_PER_MILLION: Record<string, { input: number; output: number }> = {
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'gpt-6-luna': { input: 0.1, output: 0.5 },
};

export function estimateCostUsd(model: string, usage: LlmUsage): number {
  const price = PRICE_PER_MILLION[model];
  if (!price) return 0;
  const cost = (usage.inputTokens * price.input + usage.outputTokens * price.output) / 1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

/** Rough token estimate for budgeting context and for providers that do not report usage. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
