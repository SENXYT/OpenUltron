import { beforeEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ on: true, state: {} as Record<string, unknown>, json: '', fail: null as unknown, calls: [] as [string, unknown][] }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (c: string, a: unknown) => {
    const what = c.replace('plugin:ultronuntis|', '');
    native.calls.push([what, a]);
    if (native.fail) throw native.fail;
    return what === 'data' ? { json: native.json } : what === 'search' ? { schools: [{ name: 'Tolle Schule' }] } : native.state;
  },
}));
vi.mock('../phone', () => ({ onNativePhone: () => native.on }));
import { saveSchool, school } from './school';
import { searchSchools, signIn, signOut, startSchool, syncNow, takeSchool, untisState } from './untis';

const kept = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
const page = { hidden: false, seen: null as (() => void) | null };
vi.stubGlobal('document', { get hidden() { return page.hidden; }, addEventListener: (_: string, f: () => void) => (page.seen = f), removeEventListener: () => (page.seen = null) });

const data = (at: number) => ({ at, lessons: [], exams: [], homework: [], notes: [] });
const names = () => native.calls.map(([what]) => what);
const settle = () => new Promise((r) => setTimeout(r, 5));
beforeEach(() => {
  kept.clear();
  Object.assign(native, { on: true, state: { signedIn: true, again: false, at: Date.now() }, json: '', fail: null, calls: [] });
  page.hidden = false;
});

it('takes only what is newer', async () => {
  native.json = JSON.stringify(data(1000));
  await takeSchool();
  expect(school()?.at).toBe(1000);
  saveSchool(data(2000)); // from your other device
  await takeSchool();
  expect(school()?.at).toBe(2000);
  native.json = '';
  await takeSchool();
  expect(school()?.at).toBe(2000);
});

it('gives the sentence of what went wrong, however Tauri packs it', async () => {
  native.fail = 'Die Schule kenne ich nicht.';
  await expect(searchSchools('x')).rejects.toThrow('Die Schule kenne ich nicht.');
  native.fail = { message: 'Kein Netz.' };
  await expect(syncNow()).rejects.toThrow('Kein Netz.');
  native.fail = {};
  await expect(syncNow()).rejects.toThrow('Das hat nicht geklappt.');
  expect(await untisState()).toBeNull();
});

it('signs in and out', async () => {
  await signIn({ name: 'Tolle Schule', ort: 'Ort', server: 'tolle.webuntis.com', school: 'tolle' }, 'max', 'geheim');
  expect(native.calls).toEqual([['login', { server: 'tolle.webuntis.com', school: 'tolle', name: 'Tolle Schule', user: 'max', password: 'geheim' }]]);
  expect([...kept.values()].join()).not.toContain('geheim');
  saveSchool(data(1));
  await signOut();
  expect(school()).toBeNull();
});

it('fetches once, however many ask', async () => {
  await Promise.all([syncNow(), syncNow()]);
  expect(names()).toEqual(['sync', 'data']);
});

it('fetches at the start only when it is old, and when you come back', async () => {
  let stop = startSchool();
  await settle();
  expect(names()).toEqual(['data', 'state']);
  native.state.at = Date.now() - 31 * 60_000;
  page.hidden = true;
  page.seen!();
  await settle();
  expect(names()).toHaveLength(2);
  page.hidden = false;
  page.seen!();
  await settle();
  expect(names()).toEqual(['data', 'state', 'data', 'state', 'sync', 'data']);
  stop();
  expect(page.seen).toBeNull();
  // Never by itself after a refusal, that would lock the account; nor without an account; nor on the PC.
  for (const state of [{ signedIn: true, again: true, at: 0 }, { signedIn: false, again: false, at: 0 }]) {
    Object.assign(native, { state, calls: [] });
    stop = startSchool();
    await settle();
    expect(names()).toEqual(['data', 'state']);
    stop();
  }
  Object.assign(native, { on: false, calls: [] });
  startSchool()();
  expect(native.calls).toEqual([]);
});
