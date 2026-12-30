/** What one device shows and the other scans: where the shared store is, its key, and your AI keys if you want them there too. */
import type { AiKeyName } from './keys';
import { isKey } from './box';
import type { Pair } from './sync';

const PREFIX = 'ultron-sync:1';
export type Code = { pair: Pair; ai: Partial<Record<AiKeyName, string>> };
const NAMES: [string, AiKeyName][] = [['g', 'google'], ['n', 'nvidia'], ['o', 'openrouter'], ['q', 'groq']];

export const syncCode = ({ pair, ai }: Code): string =>
  [PREFIX, pair.repo, pair.token, pair.key, ...NAMES.flatMap(([s, k]) => (ai[k] ? [`${s}=${ai[k]}`] : []))].join('\n');

export function readSyncCode(text: string): Code | null {
  const [head, repo = '', token = '', key = '', ...rest] = text.split('\n');
  if (head !== PREFIX || !/^[A-Za-z0-9-]+\/[\w.-]+$/.test(repo) || !/^[\w-]{20,300}$/.test(token) || !isKey(key)) return null;
  const ai: Code['ai'] = {};
  for (const line of rest) {
    const name = NAMES.find(([s]) => line.startsWith(`${s}=`))?.[1];
    const value = line.slice(2);
    if (name && /^[\w.-]{8,300}$/.test(value)) ai[name] = value;
  }
  return { pair: { repo, token, key }, ai };
}

/** "https://github.com/name/ultron-abgleich", "name/ultron-abgleich", "name": the repository, or ''. */
export function repoOf(typed: string): string {
  const t = typed.trim().replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '').replace(/^@/, '').replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\.git$/, '');
  const [name, repo = 'ultron-abgleich'] = t.split('/');
  return /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(name) && /^[\w.-]{1,100}$/.test(repo) ? `${name}/${repo}` : '';
}
