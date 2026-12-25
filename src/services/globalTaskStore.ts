import { useSyncExternalStore } from 'react';

export interface ActiveGlobalTask {
  id: string;
  label: string;
  current: number;
  total: number;
  paused?: boolean;
  targetTab: 'audiobooks' | 'subtitles';
}

const taskMap = new Map<string, ActiveGlobalTask>();
const listeners = new Set<() => void>();
let snapshot: ActiveGlobalTask[] = [];

function emit() {
  snapshot = Array.from(taskMap.values());
  for (const l of listeners) {
    l();
  }
}

export function reportGlobalTask(task: ActiveGlobalTask): void {
  taskMap.set(task.id, task);
  emit();
}

export function clearGlobalTask(id: string): void {
  if (taskMap.delete(id)) {
    emit();
  }
}

export function getGlobalTasksSnapshot(): ActiveGlobalTask[] {
  return snapshot;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useGlobalTasks(): ActiveGlobalTask[] {
  return useSyncExternalStore(subscribe, getGlobalTasksSnapshot, getGlobalTasksSnapshot);
}
