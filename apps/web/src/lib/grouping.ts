import type { Task } from './types';

export function groupTasksByGoal(tasks: Task[] | undefined): Map<string, Task[]> {
  const map = new Map<string, Task[]>();
  for (const task of tasks ?? []) map.set(task.goal_id, [...(map.get(task.goal_id) ?? []), task]);
  return map;
}
