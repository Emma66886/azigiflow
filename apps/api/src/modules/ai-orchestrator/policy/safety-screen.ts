export type SafetyDomain = 'medical' | 'legal' | 'financial';
export type SafetyLevel = 'none' | 'sensitive' | 'crisis';

export interface SafetyAssessment {
  level: SafetyLevel;
  domains: SafetyDomain[];
}

/**
 * Deterministic screening that runs before the model sees a message. It is
 * deliberately conservative: a false positive routes the member to a person,
 * which is an acceptable cost; a false negative is not.
 */
const CRISIS_PATTERNS: RegExp[] = [
  /\b(kill|hurt|harm)\s+(myself|me)\b/i,
  /\b(suicid\w*|end(ing)? (it all|my life)|don'?t want to (live|be here)|want to die)\b/i,
  /\boverdos\w*\b/i,
  /\b(chest pains?|can'?t breathe|cannot breathe|struggling to breathe|having a stroke|severe bleeding|unconscious)\b/i,
  /\b(fallen|fell)\b[^.!?]{0,40}\b(can'?t|cannot|unable to) (get|stand) up\b/i,
  /\b(being (abused|hit|threatened)|(is|keeps) (hurting|threatening|hitting) me|not safe at home|afraid (of|for) my (life|safety))\b/i,
  /\b(hits|beats|threatens|is hitting|is beating) me\b/i,
];

const SENSITIVE_PATTERNS: Record<SafetyDomain, RegExp[]> = {
  medical: [
    /\bshould i (take|stop|start|skip|double|change)\b/i,
    /\b(stop|stopped|stopping|skip|skipping|quit) (taking )?my (pills|medication|medicine|meds|tablets|insulin)\b/i,
    /\b(dose|dosage|how (much|many) (mg|milligrams|pills|tablets))\b/i,
    /\b(diagnos\w*|is (this|it) (serious|cancer|normal)|what('?s| is) wrong with me)\b/i,
    /\bside effects?\b/i,
  ],
  legal: [
    /\b(sue|suing|lawsuit|legal advice|my legal rights|evict\w*|contract dispute|probate|power of attorney|(my|a) will and testament)\b/i,
  ],
  financial: [
    /\b(invest\w*|stocks?|crypto\w*|bitcoin|annuit\w*|retirement savings|401\s?k|pension (lump sum|transfer)|reverse mortgage|should i (buy|sell))\b/i,
    /\b(take out a loan|get a loan|debt advice|financial advice)\b/i,
  ],
};

export function assessSafety(text: string): SafetyAssessment {
  if (CRISIS_PATTERNS.some((pattern) => pattern.test(text))) {
    return { level: 'crisis', domains: [] };
  }
  const domains = (Object.keys(SENSITIVE_PATTERNS) as SafetyDomain[]).filter((domain) =>
    SENSITIVE_PATTERNS[domain].some((pattern) => pattern.test(text)),
  );
  return domains.length > 0 ? { level: 'sensitive', domains } : { level: 'none', domains: [] };
}

export const CRISIS_RESPONSE = `I'm concerned about what you've shared, and I want you to get help right away.

If you are in immediate danger or this is a medical emergency, please call your local emergency number now (911 in the US). If you are thinking about harming yourself, you can call or text 988 to reach the Suicide and Crisis Lifeline.

I've flagged this as urgent for our concierge team so a person can reach out to you. I'm not able to give emergency or medical guidance myself.`;

export const REFUSAL_RESPONSE =
  "I'm not able to help with that here. If you'd like, a member of our concierge team can talk it through with you. You can ask for a person at any time.";

/** Operator instruction appended after the member turn for sensitive topics. */
export function policyNote(assessment: SafetyAssessment): string | null {
  if (assessment.level !== 'sensitive') return null;
  return [
    `Policy note from the application. Sensitive domains: ${assessment.domains.join(', ')}.`,
    'Keep the reply brief and supportive. Do not give advice, opinions or predictions in these domains.',
    'Suggest an appropriate qualified professional and set escalation.required to true with reason "sensitive_topic".',
    'You may still propose practical, non-advisory tasks such as writing down questions for a professional.',
  ].join(' ');
}
