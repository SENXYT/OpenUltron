/** The shared store: a private repository in your own GitHub account. It only ever sees locked boxes (box.ts). */
import { fromBase64, toBase64 } from './box';

export type Place = { repo: string; token: string }; // repo: "name/ultron-abgleich"
export type Why = 'token' | 'repo' | 'public' | 'rights' | 'net' | 'busy' | 'clash' | 'full';
export class StoreError extends Error {
  constructor(readonly why: Why) { super(why); }
}
const API = 'https://api.github.com';
const goodRepo = (r: string) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[\w.-]{1,100}$/.test(r) && !/\/\.\.?$/.test(r);

async function ask(p: Place, path: string, init: RequestInit = {}): Promise<Response> {
  if (!goodRepo(p.repo)) throw new StoreError('repo');
  let r: Response;
  try {
    r = await fetch(`${API}/repos/${p.repo}${path}`, {
      ...init, cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30_000),
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${p.token}`, ...init.headers },
    });
  } catch {
    throw new StoreError('net');
  }
  if (r.status === 401) throw new StoreError('token');
  if (r.status === 429 || (r.status === 403 && (r.headers.get('x-ratelimit-remaining') === '0' || r.headers.has('retry-after')))) throw new StoreError('busy');
  if (r.status === 403) throw new StoreError('rights');
  if (r.status >= 500) throw new StoreError('net');
  return r;
}

/** Is it there, private and writable? Throws why not. */
export async function check(p: Place): Promise<void> {
  const r = await ask(p, '');
  if (!r.ok) throw new StoreError('repo');
  const about = (await r.json()) as { private?: boolean; permissions?: { push?: boolean } };
  if (!about.private) throw new StoreError('public');
  if (about.permissions && !about.permissions.push) throw new StoreError('rights');
}

export type File = { data: Uint8Array; sha: string };
/** null: not there. 'same': nothing new since etag. */
export async function get(p: Place, path: string, etag = ''): Promise<{ file: File | null; etag: string } | 'same'> {
  const r = await ask(p, `/contents/${path}`, etag ? { headers: { 'If-None-Match': etag } } : {});
  if (r.status === 304) return 'same';
  if (r.status === 404) return { file: null, etag: '' };
  if (!r.ok) throw new StoreError('net');
  const f = (await r.json()) as { content?: string; sha: string; size?: number };
  // Over 1 MB GitHub leaves the content out here.
  const data = f.content ? fromBase64(f.content) : await big(p, f.sha);
  return { file: { data, sha: f.sha }, etag: r.headers.get('etag') ?? '' };
}
async function big(p: Place, sha: string): Promise<Uint8Array> {
  const r = await ask(p, `/git/blobs/${sha}`);
  if (!r.ok) throw new StoreError('net');
  return fromBase64(((await r.json()) as { content: string }).content);
}

/** sha: of the one it replaces, '' for a new one. Throws clash when somebody was faster. */
export async function put(p: Place, path: string, data: Uint8Array, sha = ''): Promise<string> {
  const r = await ask(p, `/contents/${path}`, { method: 'PUT', body: JSON.stringify({ message: 'Abgleich', content: toBase64(data), ...(sha && { sha }) }) });
  if (r.status === 409 || r.status === 422) throw new StoreError('clash');
  if (r.status === 404) throw new StoreError('rights'); // GitHub says "not there" when a key may only read
  if (!r.ok) throw new StoreError('net');
  return ((await r.json()) as { content: { sha: string } }).content.sha;
}
export async function remove(p: Place, path: string, sha: string): Promise<void> {
  const r = await ask(p, `/contents/${path}`, { method: 'DELETE', body: JSON.stringify({ message: 'Abgleich', sha }) });
  if (!r.ok && r.status !== 404) throw new StoreError(r.status === 409 || r.status === 422 ? 'clash' : 'net');
}
