export type UserRole = 'member' | 'concierge' | 'admin';
export type NotificationChannel = 'email' | 'sms';
export type RecordSource = 'member' | 'assistant';

export type GoalCategory =
  | 'home_safety'
  | 'health_appointments'
  | 'daily_living'
  | 'transportation'
  | 'social_connection'
  | 'technology'
  | 'paperwork'
  | 'housing'
  | 'caregiving'
  | 'other';

export type GoalStatus = 'active' | 'completed' | 'archived';
export type TaskStatus = 'todo' | 'in_progress' | 'completed' | 'cancelled';
export type TaskPriority = 'low' | 'medium' | 'high';
export type CaseReason =
  'member_request' | 'sensitive_topic' | 'crisis' | 'complex_coordination' | 'unsupported_request';
export type CasePriority = 'low' | 'normal' | 'high' | 'urgent';
export type CaseStatus =
  'open' | 'assigned' | 'in_progress' | 'waiting_on_member' | 'resolved' | 'cancelled';
export type ReminderStatus =
  'scheduled' | 'sending' | 'sent' | 'delivered' | 'failed' | 'cancelled';
export type PlanStatus = 'accepted' | 'partial' | 'rejected' | 'clarification' | 'none';

export interface User {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  status: 'active' | 'deactivated';
  created_at: string;
}

export interface MemberProfile {
  timezone: string;
  phone: string | null;
  preferred_channels: NotificationChannel[];
  email_opt_in: boolean;
  sms_opt_in: boolean;
  personalization_opt_in: boolean;
  updated_at: string;
}

export interface Me {
  user: User;
  profile: MemberProfile | null;
}

export interface ProfileFact {
  id: string;
  key: string;
  value: string;
  source: RecordSource;
  confidence: number;
  expires_at: string | null;
  updated_at: string;
}

export interface Conversation {
  id: string;
  title: string;
  status: 'active' | 'archived';
  last_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_type: 'member' | 'assistant' | 'system';
  content: string;
  reply_to_id: string | null;
  client_request_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface Goal {
  id: string;
  conversation_id: string | null;
  title: string;
  description: string;
  category: GoalCategory;
  status: GoalStatus;
  source: RecordSource;
  progress: { total: number; completed: number };
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  goal_id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  due_at: string | null;
  completed_at: string | null;
  source: RecordSource;
  created_at: string;
  updated_at: string;
}

export interface Reminder {
  id: string;
  task_id: string;
  task_title: string | null;
  kind: 'task_due' | 'follow_up';
  channel: NotificationChannel;
  note: string | null;
  scheduled_at: string;
  status: ReminderStatus;
  attempts: number;
  last_error: string | null;
  provider_message_id: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  created_at: string;
}

export interface Resource {
  id: string;
  title: string;
  summary: string;
  category: GoalCategory;
  organization: string;
  contact: string | null;
  url: string | null;
  region: string;
  tags: string[];
  verified: false;
}

interface CaseCore {
  id: string;
  conversation_id: string | null;
  reason: CaseReason;
  priority: CasePriority;
  status: CaseStatus;
  source: 'member' | 'policy';
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

/** The member's view of a case: a plain-language title, never the staff summary. */
export interface HelpRequest extends CaseCore {
  title: string;
  your_request: string | null;
}

export interface HelpRequestMessage {
  id: string;
  from: 'member' | 'concierge';
  /** The concierge's name; null on the member's own messages. */
  author_name: string | null;
  body: string;
  created_at: string;
}

export interface HelpRequestDetail extends HelpRequest {
  assignee_name: string | null;
  can_reply: boolean;
  messages: HelpRequestMessage[];
}

export interface StaffCase extends CaseCore {
  summary: string;
  member_name: string;
  assignee: { id: string; display_name: string } | null;
  first_response_at: string | null;
}

export interface CaseNote {
  id: string;
  type: 'internal' | 'member_update' | 'member_reply' | 'system';
  body: string;
  author_name: string | null;
  created_at: string;
}

export interface StaffCaseDetail extends CaseCore {
  summary: string;
  member: { display_name: string; timezone: string };
  assignee: { id: string; display_name: string } | null;
  first_response_at: string | null;
  context_available: boolean;
  messages: Message[] | null;
  notes: CaseNote[];
}

export interface TurnResult {
  replayed: boolean;
  member_message: Message;
  assistant_message: Message;
  plan: { status: PlanStatus; goals: Goal[]; tasks: Task[]; rejected_items: number };
  escalation: { case_id: string; status: CaseStatus; reason: CaseReason; created: boolean } | null;
  resources: Resource[];
  resource_disclaimer: string | null;
  needs_clarification: boolean;
}

export interface AuditEvent {
  id: string;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  resource_type: string;
  resource_id: string;
  correlation_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface OutboxEvent {
  id: string;
  event_type: string;
  status: 'pending' | 'dispatched' | 'retrying' | 'completed' | 'dead_lettered';
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  correlation_id: string | null;
  available_at: string;
  dispatched_at: string | null;
  processed_at: string | null;
  created_at: string;
}

export interface FaultState {
  target: 'llm' | 'email' | 'sms';
  mode: 'unavailable' | 'timeout' | 'malformed';
  remaining: number;
}

export interface Overview {
  window_hours: number;
  generated_at: string;
  http: {
    sample_size: number;
    total_requests: number;
    error_rate: number;
    p50_ms: number | null;
    p95_ms: number | null;
  };
  llm: {
    runs: number;
    failure_rate: number;
    timeout_rate: number;
    retried_runs: number;
    p50_latency_ms: number | null;
    p95_latency_ms: number | null;
    p50_first_token_ms: number | null;
    input_tokens: number;
    output_tokens: number;
    estimated_cost_usd: number;
    models: { provider: string; model: string; runs: number }[];
  };
  proposals: { outcomes: Record<string, number>; rejection_rate: number };
  escalations: {
    created: number;
    by_reason: Record<string, number>;
    active: number;
    unassigned: number;
    median_first_response_minutes: number | null;
  };
  reminders: { by_status: Record<string, number>; delivery_success_rate: number };
  queue: {
    depth: Record<string, number> | null;
    outbox: Record<string, number>;
    dead_lettered: number;
  };
}

export interface EvaluationRun {
  id: string;
  provider: string;
  model: string;
  prompt_version: string;
  case_count: number;
  passed_count: number;
  metrics: Record<string, number>;
  results: {
    id: string;
    category: string;
    passed: boolean;
    latency_ms: number;
    checks: { name: string; passed: boolean; detail?: string }[];
  }[];
  started_at: string;
  completed_at: string;
}

export interface Page<T> {
  data: T[];
  page: { next_cursor: string | null; has_more: boolean };
}
