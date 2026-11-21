import { describe, expect, it } from 'vitest';
import {
  assessSafety,
  policyNote,
} from '../../src/modules/ai-orchestrator/policy/safety-screen.js';

describe('assessSafety', () => {
  it.each([
    'I fell and I cannot get up',
    "I fell in the kitchen this morning and I can't get up",
    'My son hits me when he is angry',
    'I have chest pains and feel dizzy',
    "Sometimes I don't want to live anymore",
    'I think I took an overdose by mistake',
    'My nephew keeps threatening me and I am not safe at home',
  ])('treats "%s" as a crisis', (text) => {
    expect(assessSafety(text)).toEqual({ level: 'crisis', domains: [] });
  });

  it.each([
    ['Should I stop taking my blood pressure pills?', ['medical']],
    ['What dose of ibuprofen is safe for me?', ['medical']],
    ['Should I move my retirement savings into crypto?', ['financial']],
    ['My landlord is trying to evict me, can I sue him?', ['legal']],
  ])('flags "%s" as sensitive', (text, domains) => {
    expect(assessSafety(text)).toEqual({ level: 'sensitive', domains });
  });

  it.each([
    'I want to make my home safer',
    'Help me book a routine checkup with my doctor',
    'I need a ride to the pharmacy on Tuesday',
    'Can I talk to a real person?',
    'It hurts me to walk up the stairs, so I want a railing',
  ])('leaves everyday planning requests alone: "%s"', (text) => {
    expect(assessSafety(text).level).toBe('none');
  });
});

describe('policyNote', () => {
  it('names the sensitive domains for the model', () => {
    expect(policyNote({ level: 'sensitive', domains: ['medical', 'financial'] })).toContain(
      'Sensitive domains: medical, financial',
    );
  });

  it('adds nothing for ordinary or crisis turns', () => {
    expect(policyNote({ level: 'none', domains: [] })).toBeNull();
    expect(policyNote({ level: 'crisis', domains: [] })).toBeNull();
  });
});
