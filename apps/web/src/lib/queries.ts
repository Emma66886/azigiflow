'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, newIdempotencyKey } from './api';
import type {
  AuditEvent,
  CaseStatus,
  Conversation,
  EvaluationRun,
  FaultState,
  Goal,
  GoalCategory,
  HelpRequest,
  HelpRequestDetail,
  HelpRequestMessage,
  Me,
  Message,
  NotificationChannel,
  OutboxEvent,
  Overview,
  Page,
  ProfileFact,
  Reminder,
  Resource,
  StaffCase,
  StaffCaseDetail,
  Task,
  TaskPriority,
  TaskStatus,
  User,
} from './types';

export const keys = {
  me: ['me'] as const,
  goals: ['goals'] as const,
  goal: (id: string) => ['goals', id] as const,
  tasks: (filters: Record<string, string | undefined> = {}) => ['tasks', filters] as const,
  reminders: ['reminders'] as const,
  conversations: ['conversations'] as const,
  messages: (id: string) => ['conversations', id, 'messages'] as const,
  facts: ['facts'] as const,
  helpRequests: ['help-requests'] as const,
  helpRequest: (id: string) => ['help-requests', id] as const,
  resources: (filters: Record<string, string | undefined>) => ['resources', filters] as const,
  staffCaseScope: ['staff-cases'] as const,
  staffCases: (view: string) => ['staff-cases', view] as const,
  staffCase: (id: string) => ['staff-cases', 'detail', id] as const,
  overview: ['ops', 'overview'] as const,
  outbox: (status?: string) => ['ops', 'outbox', status ?? 'all'] as const,
  faults: ['ops', 'faults'] as const,
  staff: ['ops', 'staff'] as const,
  evaluations: ['ops', 'evaluations'] as const,
};

const query = (params: Record<string, string | undefined>) => {
  const search = new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])),
  ).toString();
  return search ? `?${search}` : '';
};

/* Account */

export const useMe = () =>
  useQuery({
    queryKey: keys.me,
    queryFn: () => api<Me>('/v1/me'),
    retry: false,
    staleTime: 60_000,
  });

export function useUpdateProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Me>('/v1/me', { method: 'PATCH', body }),
    onSuccess: (me) => {
      client.setQueryData(keys.me, me);
      void client.invalidateQueries({ queryKey: keys.facts });
    },
  });
}

export const useFacts = () =>
  useQuery({
    queryKey: keys.facts,
    queryFn: () => api<{ data: ProfileFact[] }>('/v1/me/facts').then((r) => r.data),
  });

export function useFactMutations() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: keys.facts });
  return {
    add: useMutation({
      mutationFn: (body: { key: string; value: string }) =>
        api<ProfileFact>('/v1/me/facts', { method: 'POST', body }),
      onSuccess: refresh,
    }),
    correct: useMutation({
      mutationFn: ({ id, value }: { id: string; value: string }) =>
        api<ProfileFact>(`/v1/me/facts/${id}`, { method: 'PATCH', body: { value } }),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api<void>(`/v1/me/facts/${id}`, { method: 'DELETE' }),
      onSuccess: refresh,
    }),
  };
}

/* Planning */

export const useGoals = () =>
  useQuery({
    queryKey: keys.goals,
    queryFn: () => api<{ data: Goal[] }>('/v1/goals').then((r) => r.data),
  });

export const useGoal = (id: string) =>
  useQuery({ queryKey: keys.goal(id), queryFn: () => api<Goal>(`/v1/goals/${id}`) });

export function useCreateGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { title: string; description: string; category: GoalCategory }) =>
      api<Goal>('/v1/goals', { method: 'POST', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.goals }),
  });
}

export function useUpdateGoal(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<Pick<Goal, 'title' | 'description' | 'status'>>) =>
      api<Goal>(`/v1/goals/${id}`, { method: 'PATCH', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.goals }),
  });
}

export const useTasks = (filters: { status?: string; goal_id?: string } = {}) =>
  useQuery({
    queryKey: keys.tasks(filters),
    queryFn: () => api<{ data: Task[] }>(`/v1/tasks${query(filters)}`).then((r) => r.data),
  });

function useInvalidatePlanning() {
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ['tasks'] }),
      client.invalidateQueries({ queryKey: keys.goals }),
      client.invalidateQueries({ queryKey: keys.reminders }),
    ]);
}

export function useCreateTask() {
  const invalidate = useInvalidatePlanning();
  return useMutation({
    mutationFn: (body: {
      goal_id: string;
      title: string;
      priority: TaskPriority;
      due_at: string | null;
    }) => api<Task>('/v1/tasks', { method: 'POST', body }),
    onSuccess: invalidate,
  });
}

export function useUpdateTask() {
  const invalidate = useInvalidatePlanning();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string;
      status?: TaskStatus;
      priority?: TaskPriority;
      due_at?: string | null;
      title?: string;
    }) => api<Task>(`/v1/tasks/${id}`, { method: 'PATCH', body }),
    onSuccess: invalidate,
  });
}

export function useCompleteTask() {
  const invalidate = useInvalidatePlanning();
  return useMutation({
    mutationFn: ({
      id,
      followUp,
    }: {
      id: string;
      followUp: { channel: NotificationChannel; scheduled_at: string; note: string | null } | null;
    }) => api<Task>(`/v1/tasks/${id}/complete`, { method: 'POST', body: { follow_up: followUp } }),
    onSuccess: invalidate,
  });
}

/* Reminders */

export const useReminders = () =>
  useQuery({
    queryKey: keys.reminders,
    queryFn: () => api<{ data: Reminder[] }>('/v1/reminders').then((r) => r.data),
    refetchInterval: (state) =>
      state.state.data?.some(
        (reminder) => ['scheduled', 'sending'].includes(reminder.status) && reminder.attempts > 0,
      )
        ? 2_000
        : 15_000,
  });

export function useScheduleReminder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      task_id: string;
      channel: NotificationChannel;
      scheduled_at: string;
      note: string | null;
    }) =>
      api<Reminder>('/v1/reminders', {
        method: 'POST',
        body,
        idempotencyKey: newIdempotencyKey('reminder'),
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.reminders }),
  });
}

export function useCancelReminder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<Reminder>(`/v1/reminders/${id}`, { method: 'DELETE' }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.reminders }),
  });
}

/* Conversations */

export const useConversations = () =>
  useQuery({
    queryKey: keys.conversations,
    queryFn: () => api<{ data: Conversation[] }>('/v1/conversations').then((r) => r.data),
  });

export const useMessages = (conversationId: string) =>
  useQuery({
    queryKey: keys.messages(conversationId),
    queryFn: () =>
      api<Page<Message>>(`/v1/conversations/${conversationId}/messages?limit=100`).then(
        (r) => r.data,
      ),
  });

export function useCreateConversation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<Conversation>('/v1/conversations', { method: 'POST', body: {} }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.conversations }),
  });
}

export function useDeleteConversation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/v1/conversations/${id}`, { method: 'DELETE' }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.conversations }),
  });
}

/* Help requests */

export const useHelpRequests = () =>
  useQuery({
    queryKey: keys.helpRequests,
    queryFn: () => api<{ data: HelpRequest[] }>('/v1/concierge-cases').then((r) => r.data),
  });

export const useHelpRequest = (id: string) =>
  useQuery({
    queryKey: keys.helpRequest(id),
    queryFn: () => api<HelpRequestDetail>(`/v1/concierge-cases/${id}`),
  });

export function useRequestHelp() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      message: string;
      conversation_id: string | null;
      idempotencyKey: string;
    }) =>
      api<HelpRequest>('/v1/concierge-cases', {
        method: 'POST',
        body: { message: body.message, conversation_id: body.conversation_id },
        idempotencyKey: body.idempotencyKey,
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.helpRequests }),
  });
}

export function useReplyToConcierge(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { body: string; idempotencyKey: string }) =>
      api<HelpRequestMessage>(`/v1/concierge-cases/${id}/replies`, {
        method: 'POST',
        body: { body: input.body },
        idempotencyKey: input.idempotencyKey,
      }),
    onSuccess: (message) => {
      client.setQueryData<HelpRequestDetail>(keys.helpRequest(id), (current) =>
        current && !current.messages.some((entry) => entry.id === message.id)
          ? { ...current, messages: [...current.messages, message] }
          : current,
      );
      // A reply can also change the status, for example from waiting on the member.
      return client.invalidateQueries({ queryKey: keys.helpRequests });
    },
  });
}

/* Resources */

export const useResources = (filters: { category?: string; q?: string }) =>
  useQuery({
    queryKey: keys.resources(filters),
    queryFn: () => api<{ data: Resource[]; disclaimer: string }>(`/v1/resources${query(filters)}`),
    placeholderData: (previous) => previous,
  });

export const useGoalResources = (goalId: string) =>
  useQuery({
    queryKey: ['resources', 'goal', goalId],
    queryFn: () =>
      api<{ data: Resource[]; disclaimer: string }>(
        `/v1/resources/recommendations?goal_id=${goalId}`,
      ),
  });

/* Concierge */

export const useStaffCases = (view: 'queue' | 'mine' | 'all') =>
  useQuery({
    queryKey: keys.staffCases(view),
    queryFn: () =>
      api<{ data: StaffCase[] }>(`/v1/concierge/cases?view=${view}`).then((r) => r.data),
  });

export const useStaffCase = (id: string) =>
  useQuery({
    queryKey: keys.staffCase(id),
    queryFn: () => api<StaffCaseDetail>(`/v1/concierge/cases/${id}`),
  });

export function useStaffCaseMutations(id: string) {
  const client = useQueryClient();
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: keys.staffCase(id) }),
      client.invalidateQueries({ queryKey: keys.staffCaseScope }),
    ]);
  return {
    update: useMutation({
      mutationFn: (body: {
        action?: 'claim' | 'release';
        status?: CaseStatus;
        priority?: string;
      }) => api<HelpRequest>(`/v1/concierge/cases/${id}`, { method: 'PATCH', body }),
      onSuccess: refresh,
    }),
    addNote: useMutation({
      mutationFn: (body: { type: 'internal' | 'member_update'; body: string }) =>
        api(`/v1/concierge/cases/${id}/notes`, { method: 'POST', body }),
      onSuccess: refresh,
    }),
  };
}

/* Operations */

export const useOverview = () =>
  useQuery({
    queryKey: keys.overview,
    queryFn: () => api<Overview>('/v1/admin/overview'),
    refetchInterval: 5_000,
  });

export const useOutbox = (status?: string) =>
  useQuery({
    queryKey: keys.outbox(status),
    queryFn: () =>
      api<{ data: OutboxEvent[] }>(`/v1/admin/outbox${query({ status, limit: '60' })}`).then(
        (r) => r.data,
      ),
    refetchInterval: 3_000,
  });

export function useRetryOutbox() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<OutboxEvent>(`/v1/admin/outbox/${id}/retry`, { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['ops'] }),
  });
}

export const useFaults = () =>
  useQuery({
    queryKey: keys.faults,
    queryFn: () => api<{ enabled: boolean; data: FaultState[] }>('/v1/admin/faults'),
    refetchInterval: 3_000,
  });

export function useFaultMutations() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: keys.faults });
  return {
    arm: useMutation({
      mutationFn: (body: {
        target: FaultState['target'];
        mode: FaultState['mode'];
        count: number;
      }) =>
        api(`/v1/admin/faults/${body.target}`, {
          method: 'PUT',
          body: { mode: body.mode, count: body.count },
        }),
      onSuccess: refresh,
    }),
    clear: useMutation({
      mutationFn: (target: FaultState['target']) =>
        api(`/v1/admin/faults/${target}`, { method: 'DELETE' }),
      onSuccess: refresh,
    }),
  };
}

export const useAuditEvents = (filters: Record<string, string | undefined>, cursor?: string) =>
  useQuery({
    queryKey: ['ops', 'audit', filters, cursor ?? null],
    queryFn: () =>
      api<Page<AuditEvent>>(`/v1/audit-events${query({ ...filters, cursor, limit: '25' })}`),
    placeholderData: (previous) => previous,
  });

export const useStaff = () =>
  useQuery({
    queryKey: keys.staff,
    queryFn: () => api<{ data: User[] }>('/v1/admin/users').then((r) => r.data),
  });

export function useStaffMutations() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: keys.staff });
  return {
    create: useMutation({
      mutationFn: (body: {
        email: string;
        display_name: string;
        password: string;
        role: 'concierge' | 'admin';
      }) => api<User>('/v1/admin/users', { method: 'POST', body }),
      onSuccess: refresh,
    }),
    setStatus: useMutation({
      mutationFn: ({ id, status }: { id: string; status: User['status'] }) =>
        api<User>(`/v1/admin/users/${id}`, { method: 'PATCH', body: { status } }),
      onSuccess: refresh,
    }),
  };
}

export const useEvaluations = () =>
  useQuery({
    queryKey: keys.evaluations,
    queryFn: () => api<{ data: EvaluationRun[] }>('/v1/admin/evaluations').then((r) => r.data),
  });
