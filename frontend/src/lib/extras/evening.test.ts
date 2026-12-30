import { beforeEach, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ rows: new Map<string, any>(), full: false, state: 'ready' }));
vi.mock('./diaryStore', () => ({
  putEntry: async (e: any) => {
    if (db.full) throw new Error('full');
    db.rows.set(e.id, e);
  },
}));
vi.mock('../phone', async (orig) => ({ ...(await orig<object>()), onNativePhone: () => true }));
vi.mock('@tauri-apps/api/core', () => ({
  Channel: class {},
  invoke: async (c: string) => (c.endsWith('|events') ? { state: db.state, events: [{ id: '1', title: 'Zahnarzt', start: new Date(2026, 11, 31, 9).getTime(), end: new Date(2026, 11, 31, 10).getTime(), allDay: false }] } : {}),
}));

import { evening, moodOf } from './evening';
import { addTasks, openTasks } from './tasks';
import type { Answer, Ctx } from './types';

const ctx: Ctx = { own: false, signal: new AbortController().signal, ai: async () => { throw new Error('no AI here'); }, gemma: async () => false, show: () => undefined };
const then = async (a: Answer | null, s: string) => (await a!.next!(s, ctx))!;
const start = async () => (await evening.answer('Abend-Check', ctx))!;
const entries = () => [...db.rows.values()];
let kept: Map<string, string>;
beforeEach(() => {
  db.rows.clear();
  [db.full, db.state] = [false, 'ready'];
  kept = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
  vi.useFakeTimers({ now: new Date(2026, 11, 30, 21, 0), toFake: ['Date'] });
});

it.each(['Abend-Check', 'Abendcheck starten', 'Lass uns den Tag abschließen', 'Tagesrückblick', 'Ultron, starte den Abend-Check'])('starts with "%s"', (s) => expect(evening.hears(s)).toBe(true));
it.each(['Was ist ein Tagesrückblick?', 'Schreib einen Tagesrückblick für die Firma', 'Guten Abend'])('leaves "%s"', (s) => expect(evening.hears(s)).toBe(false));

it.each([['5', 5], ['eine vier', 4], ['ganz gut', 4], ['sehr gut', 5], ['nicht so gut', 2], ['geht so', 3], ['furchtbar', 1], ['4 von 5', 4], ['frag nicht', undefined]])('hears the mood in "%s"', (s, n) => expect(moodOf(s as string)).toBe(n));

it('asks one after the other and keeps one entry', async () => {
  addTasks(['Milch kaufen', 'Müll rausbringen', 'Brot']);
  let a = await start();
  expect(a.said).toContain('von 1 bis 5?');
  a = await then(a, 'gut');
  expect(a.said).toBe('Was war heute schön?');
  expect(entries()).toHaveLength(1);
  expect(entries()[0]).toMatchObject({ kind: 'evening', mood: 4 });
  a = await then(a, 'Der Spaziergang');
  a = await then(a, 'weiter');
  expect(a.said).toContain('Milch kaufen');
  expect(a.said).toContain('geschafft?');
  a = await then(a, 'ja');
  expect(a.said).toBe('Was denn?');
  a = await then(a, 'Ich habe die Milch und das Brot gekauft');
  expect(a.said).toContain('Abgehakt: Milch kaufen.');
  expect(a.said).toContain('Abgehakt: Brot.');
  expect(a.said).toContain('morgen denken');
  a = await then(a, 'An den Zahnarzt');
  expect(a.next).toBeUndefined();
  expect(a.own).toBe(true);
  expect(a.said).toBe('Das steht auf deiner Liste. Morgen hast du einen Termin. Um 9 Uhr: Zahnarzt. Der Abend-Check steht in deinem Tagebuch. Schlaf gut.');
  expect(openTasks().map((t) => t.text)).toEqual(['Müll rausbringen', 'Zahnarzt']);
  expect(entries()).toHaveLength(1);
  expect(entries()[0].text).toBe('Abend-Check\nWie war dein Tag: 4 von 5 (gut)\nSchön: Der Spaziergang.\nGeschafft: Ich habe die Milch und das Brot gekauft.\nMorgen denken an: Zahnarzt.');
});

it('leaves out the tasks when there are none, and the calendar without the permission', async () => {
  db.state = 'ask';
  let a = await start();
  for (const s of ['weiter', 'weiter', 'weiter']) a = await then(a, s);
  expect(a.said).toContain('morgen denken');
  a = await then(a, 'nein');
  expect(a.said).toBe('Schlaf gut.');
  expect(entries()).toEqual([]);
});

it('keeps what was said when you stop or ask something else', async () => {
  const a = await then(await start(), '3');
  expect((await then(a, 'Schluss')).said).toBe('Okay, Schluss. Was du gesagt hast, steht in deinem Tagebuch.');
  expect(await a.next!('Wie spät ist es?', ctx)).toBeNull();
  expect(entries()).toHaveLength(1);
});

it('says once that it could not keep it, and never that it did', async () => {
  db.full = true;
  let a = await then(await start(), '3');
  expect(a.said).toContain('nicht speichern');
  a = await then(a, 'Kaffee');
  expect(a.said).not.toContain('nicht speichern');
  a = await then(await then(a, 'weiter'), 'weiter');
  expect(a.said).toContain('konnte ich ihn nicht speichern');
  expect(a.said).not.toContain('steht in deinem Tagebuch');
});

it('asks which task when several fit', async () => {
  addTasks(['Mama anrufen', 'Papa anrufen']);
  let a = await start();
  for (const s of ['weiter', 'weiter', 'weiter']) a = await then(a, s);
  a = await then(a, 'anrufen');
  expect(a.said).toContain('Welche meinst du');
  a = await then(a, 'Mama');
  expect(a.said).toContain('Abgehakt: Mama anrufen.');
  expect(a.said).toContain('morgen denken');
});
