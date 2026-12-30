/** The free AIs' keys, from one of your devices straight to the other: never through the shared store. */
import { LINKED, loadLink, saveLink } from '../phone';

export const AI_KEYS = ['google', 'nvidia', 'openrouter', 'groq'] as const;
export type AiKeyName = (typeof AI_KEYS)[number];
export const myKeys = (): Partial<Record<AiKeyName, string>> => {
  const link = loadLink();
  return Object.fromEntries(AI_KEYS.flatMap((k) => (link[k] ? [[k, link[k]]] : [])));
};
/** Fills only what is empty here. How many. */
export function takeKeys(ai: Partial<Record<AiKeyName, string>>): number {
  const link = loadLink();
  const fresh = AI_KEYS.filter((k) => ai[k] && !link[k]);
  if (fresh.length) saveLink({ ...link, ...Object.fromEntries(fresh.map((k) => [k, ai[k]!])) });
  if (fresh.length) window.dispatchEvent(new Event(LINKED));
  return fresh.length;
}
