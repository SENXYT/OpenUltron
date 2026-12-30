/** What Ultron is doing right now, step by step: on the screen while he works, and in Android's notification. */
import { useSyncExternalStore } from 'react';

export type Step = { text: string; is: 'now' | 'done' | 'failed' };
let list: Step[] = [];
const hearers = new Set<() => void>();
const set = (next: Step[]) => ((list = next), hearers.forEach((h) => h()));

export const steps = (): Step[] => list;
export function onSteps(hear: () => void): () => void {
  hearers.add(hear);
  return () => void hearers.delete(hear);
}
export const useSteps = (): Step[] => useSyncExternalStore(onSteps, steps, steps);

/** The next step; the one before is done. Never what you said or wrote: the notification shows it too. */
export function step(text: string): void {
  const now = list[list.length - 1];
  if (now?.is === 'now' && now.text === text) return;
  set([...list.map((s) => (s.is === 'now' ? { ...s, is: 'done' as const } : s)), { text, is: 'now' as const }].slice(-6));
}
/** That one didn't work out. *text*: what to show instead of it. */
export const stepFailed = (which: string, text = which): void => set(list.map((s) => (s.text === which && s.is === 'now' ? { text, is: 'failed' } : s)));
export const stepsDone = (): void => (list.some((s) => s.is === 'now') ? set(list.map((s) => (s.is === 'now' ? { ...s, is: 'done' } : s))) : undefined);
export const clearSteps = (): void => (list.length ? set([]) : undefined);
