import type { Tone } from '@/components/ui/feedback';
import type { CasePriority, CaseReason, CaseStatus } from '@/lib/types';

export const REASON_LABEL: Record<CaseReason, string> = {
  member_request: 'Asked for a person',
  sensitive_topic: 'Sensitive topic',
  crisis: 'Possible crisis',
  complex_coordination: 'Needs coordination',
  unsupported_request: 'Outside assistant scope',
};

export const PRIORITY_TONE: Record<CasePriority, Tone> = {
  urgent: 'danger',
  high: 'warning',
  normal: 'info',
  low: 'neutral',
};

export const PRIORITY_BAR: Record<CasePriority, string> = {
  urgent: 'bg-danger',
  high: 'bg-warning',
  normal: 'bg-info',
  low: 'bg-ink-faint',
};

export const STATUS_TONE: Record<CaseStatus, Tone> = {
  open: 'warning',
  assigned: 'info',
  in_progress: 'info',
  waiting_on_member: 'neutral',
  resolved: 'success',
  cancelled: 'neutral',
};
