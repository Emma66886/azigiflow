import { estimateTokens } from '../../../infrastructure/llm/pricing.js';
import type { LlmMessage } from '../../../infrastructure/llm/types.js';
import type { SenderType } from '../../../shared/domain.js';

export interface HistoryMessage {
  senderType: SenderType;
  content: string;
}

export interface MemberTurnInput {
  displayName: string;
  timezone: string;
  now: Date;
  facts: { key: string; value: string }[];
  activeGoals: string[];
  message: string;
}

const RESERVED_TAGS = /<\/?\s*(member_context|member_message)\s*>/gi;

/** Stops member text from closing or opening the tags that delimit untrusted content. */
export function neutraliseTags(text: string): string {
  return text.replace(RESERVED_TAGS, '[removed tag]');
}

/**
 * Picks the most recent history that fits the token budget, returned in
 * chronological order and starting with a member turn as the API requires.
 * System notices are not part of the dialogue and are skipped.
 */
export function selectHistory(newestFirst: HistoryMessage[], budgetTokens: number): LlmMessage[] {
  const selected: LlmMessage[] = [];
  let used = 0;

  for (const message of newestFirst) {
    if (message.senderType === 'system') continue;
    const content =
      message.senderType === 'member' ? neutraliseTags(message.content) : message.content;
    const cost = estimateTokens(content);
    if (used + cost > budgetTokens) break;
    used += cost;
    selected.push({ role: message.senderType === 'member' ? 'user' : 'assistant', content });
  }

  selected.reverse();
  while (selected.length > 0 && selected[0]!.role !== 'user') selected.shift();
  return selected;
}

export function renderMemberTurn(input: MemberTurnInput): string {
  const today = new Intl.DateTimeFormat('en-GB', {
    timeZone: input.timezone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(input.now);

  const lines = [
    '<member_context>',
    `Display name: ${neutraliseTags(input.displayName)}`,
    `Time zone: ${input.timezone}`,
    `Today: ${today}`,
  ];
  if (input.facts.length > 0) {
    lines.push(
      'Known details:',
      ...input.facts.map((fact) => `- ${fact.key}: ${neutraliseTags(fact.value)}`),
    );
  }
  if (input.activeGoals.length > 0) {
    lines.push('Active goals:', ...input.activeGoals.map((title) => `- ${neutraliseTags(title)}`));
  }
  lines.push(
    '</member_context>',
    '',
    '<member_message>',
    neutraliseTags(input.message),
    '</member_message>',
  );
  return lines.join('\n');
}

export interface ContextBudget {
  tokenBudget: number;
  maxMessages: number;
}

/**
 * The member turn (context block and message) is always sent; whatever budget
 * remains is filled with recent history.
 */
export function assembleMessages(
  history: HistoryMessage[],
  turn: MemberTurnInput,
  budget: ContextBudget,
  operatorNote: string | null,
): { messages: LlmMessage[]; historyCount: number; estimatedTokens: number } {
  const memberTurn = renderMemberTurn(turn);
  const turnTokens = estimateTokens(memberTurn);
  const historyBudget = Math.max(0, budget.tokenBudget - turnTokens);
  const selected = selectHistory(history.slice(0, budget.maxMessages), historyBudget);

  const messages: LlmMessage[] = [...selected, { role: 'user', content: memberTurn }];
  if (operatorNote) messages.push({ role: 'system', content: operatorNote });

  const estimatedTokens = messages.reduce(
    (total, message) => total + estimateTokens(message.content),
    0,
  );
  return { messages, historyCount: selected.length, estimatedTokens };
}
