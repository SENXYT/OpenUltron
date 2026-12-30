/**
 * Keeps your devices alike: tasks, calendar, marks and what Ultron shall remember. Each device fetches what the others have,
 * brings it together with its own (lib/extras/keep.ts: the newer word wins) and puts the result back, locked.
 * Never in it: the diary, private chats, samples of your handwriting, passwords and AI keys.
 */
import { KEPT, tellKept, type Row } from '../extras/keep';
import { saveLink, loadLink } from '../phone';
import { isKey, lock, unlock } from './box';
import { check, get, put, StoreError, type Place, type Why } from './store';

export type Shared = { key: string; rows(): Row[]; merge(rows: unknown): boolean };
const shelves = new Map<string, Shared>();
/** Everything that wants to be on all devices says so once. */
export const share = (s: Shared): void => void shelves.set(s.key, s);

export type Pair = Place & { key: string };
const FILE = 'ultron.box';
const LAST = 'ultron.phone.synced';

export function pair(): Pair | null {
  try {
    const p = JSON.parse(loadLink().sync || 'null') as Pair | null;
    return p && p.repo && p.token && isKey(p.key) ? p : null;
  } catch {
    return null;
  }
}
const setPair = (p: Pair | null) => saveLink({ ...loadLink(), sync: p ? JSON.stringify(p) : '' });

export type SyncState = { on: boolean; at: number; why?: Why | 'key'; busy: boolean };
let why: SyncState['why'];
let busy: Promise<boolean> | null = null;
let seen = { etag: '', sha: '', sent: '' };
export const syncState = (): SyncState => ({ on: !!pair(), at: Number(localStorage.getItem(LAST)) || 0, why, busy: !!busy });
export const SYNCED = 'ultron:synced'; // a window event: the state changed
const tell = () => void (typeof window !== 'undefined' && window.dispatchEvent?.(new Event(SYNCED)));

export const WHY: Record<Why | 'key', string> = {
  token: 'GitHub nimmt den Zugangsschlüssel nicht mehr an. Mach einen neuen und verbinde neu.',
  repo: 'Den Speicher gibt es nicht, oder der Zugangsschlüssel gilt nicht für ihn.',
  public: 'Dieser Speicher ist öffentlich. Stell ihn auf GitHub auf „Private“, vorher schicke ich nichts dorthin.',
  rights: 'Der Zugangsschlüssel darf dort nur lesen. Er braucht „Contents: Read and write“.',
  net: 'GitHub ist gerade nicht erreichbar. Ich versuche es später wieder.',
  busy: 'GitHub macht gerade Pause für uns. Ich versuche es später wieder.',
  clash: 'Beide Geräte haben gleichzeitig gespeichert. Ich versuche es gleich noch einmal.',
  full: 'Auf diesem Gerät ist kein Platz mehr.',
  key: 'Der Speicher ist mit einem anderen Schlüssel verschlossen. Scanne den Code von deinem anderen Gerät.',
};

const mine = (): string => JSON.stringify(Object.fromEntries([...shelves].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, s]) => [k, [...s.rows()].sort((a, b) => (a.id < b.id ? -1 : 1))])));

async function round(p: Pair): Promise<boolean> {
  let changed = false;
  for (let go = 0; ; go++) {
    const got = await get(p, FILE, seen.etag);
    let others: Record<string, unknown> = {};
    if (got !== 'same') {
      if (got.file) {
        let plain: Uint8Array;
        try {
          plain = await unlock(got.file.data, p.key, FILE);
        } catch {
          throw new Error('key');
        }
        const text = new TextDecoder().decode(plain);
        others = (JSON.parse(text) as Record<string, unknown>) ?? {};
        let any = false;
        for (const [k, s] of shelves) {
          try {
            any = s.merge(others[k]) || any;
          } catch {
            throw new StoreError('full');
          }
        }
        changed = changed || any;
        seen = { etag: got.etag, sha: got.file.sha, sent: text };
      } else seen = { etag: '', sha: '', sent: '' };
    } else others = JSON.parse(seen.sent) as Record<string, unknown>;
    // A newer Ultron on the other device may share more than this one knows: that stays in there.
    const all = JSON.stringify(Object.fromEntries(Object.entries({ ...others, ...(JSON.parse(mine()) as object) }).sort(([a], [b]) => (a < b ? -1 : 1))));
    if (all === seen.sent) return changed;
    try {
      const sha = await put(p, FILE, await lock(new TextEncoder().encode(all), p.key, FILE), seen.sha);
      seen = { etag: '', sha, sent: all };
      return changed;
    } catch (e) {
      if (!(e instanceof StoreError && e.why === 'clash') || go > 3) throw e;
      seen = { etag: '', sha: '', sent: '' };
      await new Promise((r) => setTimeout(r, 300 * (go + 1) + Math.random() * 700));
    }
  }
}

/** Once around. false: it did not work, syncState() says why. */
export function syncNow(): Promise<boolean> {
  const p = pair();
  if (!p) return Promise.resolve(false);
  busy ??= round(p)
    .then(
      (changed) => {
        why = undefined;
        localStorage.setItem(LAST, String(Date.now()));
        if (changed) (quiet = true), tellKept(), (quiet = false);
        return true;
      },
      (e: unknown) => {
        why = e instanceof StoreError ? e.why : e instanceof Error && e.message === 'key' ? 'key' : 'net';
        return false;
      },
    )
    .finally(() => ((busy = null), tell()));
  tell();
  return busy;
}
let quiet = false; // its own news are no reason to send again

/** Tries it out first and keeps it only when it works. Returns why not. */
export async function connect(p: Pair): Promise<Why | 'key' | null> {
  try {
    await check(p);
  } catch (e) {
    return e instanceof StoreError ? e.why : 'net';
  }
  await busy;
  const before = pair();
  seen = { etag: '', sha: '', sent: '' };
  setPair(p);
  if (await syncNow()) return null;
  const no = why ?? 'net';
  if (no !== 'net' && no !== 'busy') (setPair(before), (why = undefined));
  tell();
  return no;
}
/** This device only: what is here and what is on the others stays. */
export async function disconnect(): Promise<void> {
  await busy;
  setPair(null);
  seen = { etag: '', sha: '', sent: '' };
  why = undefined;
  localStorage.removeItem(LAST);
  tell();
}

/** While the app runs: shortly after a change, when you come back to it, and every minute as long as you look. */
export function startSync(): () => void {
  let soon = 0;
  let wait = 0;
  const go = async () => {
    if (!pair() || Date.now() < wait) return;
    // Something is wrong for longer: don't knock every minute.
    wait = (await syncNow()) ? 0 : Date.now() + (why === 'net' || why === 'clash' ? 60_000 : 10 * 60_000);
  };
  const later = () => {
    if (quiet) return;
    clearTimeout(soon);
    soon = window.setTimeout(go, 3000);
  };
  const back = () => void (document.visibilityState === 'visible' ? go() : soon && (clearTimeout(soon), (soon = 0), go()));
  window.addEventListener(KEPT, later);
  window.addEventListener('online', back);
  document.addEventListener('visibilitychange', back);
  const beat = window.setInterval(() => document.visibilityState === 'visible' && void go(), 60_000);
  void go();
  return () => {
    clearTimeout(soon);
    clearInterval(beat);
    window.removeEventListener(KEPT, later);
    window.removeEventListener('online', back);
    document.removeEventListener('visibilitychange', back);
  };
}
