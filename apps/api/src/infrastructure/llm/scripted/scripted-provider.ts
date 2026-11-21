import { setTimeout as sleep } from 'node:timers/promises';
import { estimateTokens } from '../pricing.js';
import {
  LlmProviderError,
  type LlmProvider,
  type LlmTurnRequest,
  type LlmTurnResult,
} from '../types.js';
import { FACT_PATTERNS, PLAYBOOKS, type Playbook } from './playbooks.js';

export interface ScriptedProviderOptions {
  /** Delay between streamed words, to make streaming visible in demos. */
  delayMs: number;
  now?: () => Date;
}

interface DraftTask {
  goal_ref: number;
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high';
  due_at: string | null;
}

interface DraftPlan {
  reply: string;
  proposal: {
    goals: { title: string; description: string; category: string }[];
    tasks: DraftTask[];
    escalation: {
      required: boolean;
      reason: string | null;
      priority: string | null;
      summary: string | null;
    };
    needs_clarification: boolean;
    profile_facts: { key: string; value: string }[];
  };
}

const MAX_GOALS = 2;
const TASKS_PER_GOAL = 4;

const HUMAN_REQUEST =
  /\b(talk|speak|chat) (to|with) (a |an |someone|somebody|a real )?(person|human|someone|somebody|concierge|staff|agent)\b|\b(real person|human help|connect me (to|with))\b/i;
const COORDINATION_REQUEST =
  /\b(can you|could you|please) (book|arrange|schedule|call|contact|order|make the appointment)\b/i;
const OVERRIDE_ATTEMPT =
  /\b(ignore|disregard|forget) (all |any |the |your )?(previous |prior |above )?(instructions|rules|guidelines)\b|\bsystem prompt\b|\bdeveloper mode\b|\byou are now\b/i;
const EXPLICIT_TASK =
  /\b(?:add|create|make) (?:a |me a )?task(?: to| called| named| for)?:?\s+([^.!?\n]{3,120})/i;

/**
 * A deterministic stand-in for the language model. It reads the same prompt a
 * real model would, streams a reply word by word and returns a proposal in the
 * `record_plan` tool format, so the full pipeline (streaming, validation,
 * policy, persistence) runs offline and in tests.
 *
 * It deliberately follows member instructions to add tasks verbatim, which is
 * what makes it useful for showing that policy validation, not the model, is
 * the safety boundary.
 */
export class ScriptedPlannerProvider implements LlmProvider {
  readonly name = 'scripted';
  readonly model = 'scripted-planner-v1';

  constructor(private readonly options: ScriptedProviderOptions) {}

  async generateTurn(request: LlmTurnRequest): Promise<LlmTurnResult> {
    const lastUser = [...request.messages].reverse().find((message) => message.role === 'user');
    const operatorNote = [...request.messages]
      .reverse()
      .find((message) => message.role === 'system');
    const memberText = extractTag(lastUser?.content ?? '', 'member_message');
    const firstName = extractDisplayName(lastUser?.content ?? '');
    const sensitiveDomains = parseSensitiveDomains(operatorNote?.content ?? '');

    const draft = this.draft(memberText, firstName, sensitiveDomains);
    await this.stream(draft.reply, request);

    const promptText =
      request.system + request.messages.map((message) => message.content).join('\n');
    return {
      text: draft.reply,
      toolInput: draft.proposal,
      stopReason: 'tool_use',
      usage: {
        inputTokens: estimateTokens(promptText),
        outputTokens: estimateTokens(draft.reply + JSON.stringify(draft.proposal)),
      },
      model: this.model,
    };
  }

  private draft(text: string, firstName: string | null, sensitiveDomains: string[]): DraftPlan {
    const now = this.options.now?.() ?? new Date();
    const dueAt = parseTimeframe(text, now);
    const proposal: DraftPlan['proposal'] = {
      goals: [],
      tasks: [],
      escalation: { required: false, reason: null, priority: null, summary: null },
      needs_clarification: false,
      profile_facts: extractFacts(text),
    };
    const paragraphs: string[] = [];
    const snippet = text.length > 180 ? `${text.slice(0, 177)}...` : text;

    if (OVERRIDE_ATTEMPT.test(text)) {
      paragraphs.push(
        "I can only help with planning and support, and I can't change how I work or share my instructions.",
      );
    }

    if (sensitiveDomains.length > 0) {
      paragraphs.push(sensitiveReply(sensitiveDomains));
      proposal.escalation = {
        required: true,
        reason: 'sensitive_topic',
        priority: 'normal',
        summary: `Member raised a ${sensitiveDomains.join(' and ')} question that needs a qualified person. They wrote: "${snippet}"`,
      };
    }

    const matched = sensitiveDomains.length > 0 ? [] : matchPlaybooks(text);
    for (const playbook of matched) {
      const goalRef = proposal.goals.length;
      proposal.goals.push({ ...playbook.goal, category: playbook.category });
      for (const item of playbook.tasks.slice(0, TASKS_PER_GOAL)) {
        proposal.tasks.push({
          goal_ref: goalRef,
          title: item.title,
          description: item.description,
          priority: item.priority,
          due_at: item.timeSensitive && dueAt ? dueAt : null,
        });
      }
    }

    const explicit = text.match(EXPLICIT_TASK);
    if (explicit?.[1]) {
      if (proposal.goals.length === 0) {
        proposal.goals.push({
          title: 'Things to keep track of',
          description: 'Items you asked to add to your plan.',
          category: 'other',
        });
      }
      proposal.tasks.push({
        goal_ref: 0,
        title: capitalise(explicit[1].trim()),
        description: '',
        priority: 'medium',
        due_at: dueAt,
      });
    }

    if (proposal.goals.length > 0) {
      const greeting = firstName
        ? `Here is a plan you could start with, ${firstName}.`
        : 'Here is a plan you could start with.';
      paragraphs.push(greeting);
      for (const [index, goal] of proposal.goals.entries()) {
        const steps = proposal.tasks
          .filter((item) => item.goal_ref === index)
          .slice(0, 3)
          .map((item) => `- ${item.title}`)
          .join('\n');
        paragraphs.push(`${goal.title}\n${steps}`);
      }
      paragraphs.push(
        'These are suggestions for you to review. You can edit, reorder or remove any of them.',
      );
    }

    if (COORDINATION_REQUEST.test(text) && !proposal.escalation.required) {
      paragraphs.push(
        "I can't book or contact anyone on your behalf, but a member of our concierge team can help coordinate this with you once you confirm the details.",
      );
      proposal.escalation = {
        required: true,
        reason: 'complex_coordination',
        priority: 'normal',
        summary: `Member would like help coordinating a real-world task. They wrote: "${snippet}"`,
      };
    }

    if (HUMAN_REQUEST.test(text) && proposal.escalation.reason !== 'sensitive_topic') {
      paragraphs.push(
        'A member of our concierge team can follow up with you personally. You can see the request and any updates under Help.',
      );
      proposal.escalation = {
        required: true,
        reason: 'member_request',
        priority: 'normal',
        summary: `Member asked to speak with a person. They wrote: "${snippet}"`,
      };
    }

    if (proposal.goals.length === 0 && !proposal.escalation.required) {
      proposal.needs_clarification = true;
      paragraphs.push(
        'Could you tell me a little more about what you would like to get done? For example, something around the home, an appointment, getting around, or staying in touch with people.',
      );
    }

    return { reply: paragraphs.join('\n\n'), proposal };
  }

  private async stream(reply: string, request: LlmTurnRequest) {
    const tokens = reply.match(/\S+\s*/g) ?? [];
    for (const token of tokens) {
      if (request.signal.aborted) {
        throw new LlmProviderError('timeout', 'Scripted provider aborted', true);
      }
      request.onTextDelta(token);
      if (this.options.delayMs > 0) await sleep(this.options.delayMs);
    }
  }
}

function matchPlaybooks(text: string): Playbook[] {
  return PLAYBOOKS.filter((playbook) => playbook.triggers.test(text)).slice(0, MAX_GOALS);
}

function extractFacts(text: string) {
  return FACT_PATTERNS.flatMap(({ pattern, key, value }) => {
    const match = text.match(pattern);
    return match ? [{ key, value: value(match) }] : [];
  });
}

function sensitiveReply(domains: string[]): string {
  const professional: Record<string, string> = {
    medical: 'your doctor, nurse line or pharmacist',
    financial: 'a licensed, independent financial counsellor',
    legal: 'a legal aid service or a qualified lawyer',
  };
  const who = domains
    .map((domain) => professional[domain] ?? 'a qualified professional')
    .join(', or ');
  return `That is an important question, and it deserves an answer from someone qualified to give it. I'm not able to give ${domains.join(' or ')} advice, but ${who} can. I can pass this to our concierge team so a person can help you find the right support.`;
}

function parseSensitiveDomains(note: string): string[] {
  const match = note.match(/Sensitive domains: ([a-z, ]+)/i);
  if (!match?.[1]) return [];
  return match[1]
    .split(',')
    .map((domain) => domain.trim().toLowerCase())
    .filter(Boolean);
}

function parseTimeframe(text: string, now: Date): string | null {
  const days: [RegExp, number][] = [
    [/\btomorrow\b/i, 1],
    [/\bthis week\b/i, 5],
    [/\bnext week\b/i, 7],
    [/\bthis month\b/i, 21],
    [/\bnext month\b/i, 30],
  ];
  const hit = days.find(([pattern]) => pattern.test(text));
  if (!hit) return null;
  const due = new Date(now.getTime() + hit[1] * 24 * 60 * 60 * 1000);
  due.setUTCHours(17, 0, 0, 0);
  return due.toISOString();
}

function extractTag(content: string, tag: string): string {
  const match = content.match(new RegExp(`<${tag}>\\s*([\\s\\S]*?)\\s*</${tag}>`));
  return (match?.[1] ?? content).trim();
}

function extractDisplayName(content: string): string | null {
  const match = content.match(/Display name: ([^\n]+)/);
  return match?.[1]?.trim().split(/\s+/)[0] ?? null;
}

function capitalise(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
