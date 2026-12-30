/** All extras together: what each takes, what it leaves to others, and what happens while one waits for an answer. */
import { beforeEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ calls: [] as string[], entries: [] as { text: string }[] }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (c: string, a: Record<string, unknown>) => {
    native.calls.push(`${c.split('|')[0].replace('plugin:ultron', '')} ${(a?.action as string) ?? c.split('|')[1]}`);
    if (c === 'plugin:ultroncommand|run') return { said: 'Timer läuft.' };
    if (c.startsWith('plugin:ultroncalendar')) return { state: 'ready', events: [], calendars: [{ id: '1', name: 'x', account: 'x', primary: true }] };
    if (c === 'plugin:ultronremind|state') return { notes: true, place: 'ready', pilot: true, live: true };
    if (c === 'plugin:ultronremind|put') return { state: a.app === 'Arbeit' ? 'noapp' : 'done', name: a.app || a.place };
    return {};
  },
}));
vi.mock('../phone', async (real) => ({ ...(await real<object>()), onNativePhone: () => true }));
vi.mock('./diaryStore', () => ({ putEntry: async (e: { text: string }) => void (native.entries = [e]), loadEntries: async () => [], deleteEntry: vi.fn() }));
import { goodbye } from '../mind';
import { answersExtra, dropExtra, extraCommand, extraHears, extraWaits } from '.';
import { readTasks } from './tasks';
import { moodOf } from './evening';
import { readWhen } from './when';
import type { Ctx } from './types';

const ctx = { own: false, signal: new AbortController().signal, ai: async () => '', gemma: async () => false, show: vi.fn() } as Ctx;
const say = (s: string) => extraCommand(s, ctx);
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  dropExtra();
  native.calls = [];
  native.entries = [];
  vi.useRealTimers();
});

it.each([
  'Schreib in WhatsApp an Mama: Ich setze Milch auf die Liste', 'Schreib hier: Milch und Brot auf die Liste', 'Schreib in Notes eine Einkaufsliste mit Milch',
  'Trag im Feld Name Tom ein', 'Trag meinen Namen ein', 'Trag das ein',
  'Lösch alle meine Erinnerungen', 'Lösche alle Erinnerungen', 'Merk dir, dass ich auf Ebene 3 parke',
  'Stell einen Timer auf 10 Minuten', 'Weck mich um 7', 'Erinnere mich um 18 Uhr an die Wäsche', 'Öffne YouTube', 'Wie wird das Wetter morgen?', 'Schalte dich aus', 'Sei ruhig',
])('leaves alone: %s', (s) => expect(extraHears(s)).toBe(false));

it.each([
  'Trag morgen um 15 Uhr Zahnarzt ein', 'Trag einen Termin ein', 'Setz Milch auf die Liste', 'Schreib Milch und Brot auf die Liste', 'Tagebuch: heute war schön',
  'Kannst du mich an die Hausaufgaben erinnern, wenn ich YouTube öffne', 'Erinnere mich daran, wenn ich nach Hause komme, die Blumen zu gießen',
  'Erinnere mich an meine Tabletten, wenn ich heute Abend nach Hause komme', 'Erinnere mich bei Oma an die Blumen',
])('takes: %s', (s) => expect(extraHears(s)).toBe(true));

it('does a command in the middle of the diary, and asks on', async () => {
  await say('Neuer Tagebucheintrag');
  await say('Heute war ich schwimmen');
  const got = await say('Stell einen Timer auf 10 Minuten');
  expect(got!.said).toBe('Timer läuft. Notiert. Noch etwas?');
  await say('Danach gab es Eis');
  expect(native.entries[0].text).toBe('Heute war ich schwimmen. Danach gab es Eis.');
  expect((await say('stopp'))!.said).toContain('steht in deinem Tagebuch');
});

it('sets the alarm instead of making a task or an appointment of it', async () => {
  await say('Trag einen Termin ein');
  expect(await say('Stell einen Timer auf 5 Minuten')).toBeNull(); // the page runs it
  expect(extraWaits()).toBe(false);
  await say('Erinnere mich, wenn ich zu Hause bin');
  expect((await say('nein'))!.said).toBe('Okay.');
  expect(native.calls).not.toContain('remind put');
  expect(readTasks()).toEqual([]);
});

it('never hands late diary words to somebody else', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  await say('Neuer Tagebucheintrag');
  vi.setSystemTime(Date.now() + 5 * 60_000);
  expect((await say('Ich war heute sehr traurig'))!.said).toBe('Notiert. Noch etwas?');
  vi.setSystemTime(Date.now() + 30 * 60_000);
  expect(await say('Aber jetzt geht es wieder')).toMatchObject({ said: 'Gehört das noch zu deinem Tagebuch?', own: true });
  await say('ja');
  expect(native.entries[0].text).toBe('Ich war heute sehr traurig. Aber jetzt geht es wieder.');
});

it('knows a farewell from an answer', () => {
  for (const s of ['Schalte dich aus', 'Tschüss', 'Gute Nacht', 'Ich brauche dich nicht mehr', 'Sei still']) expect(!!goodbye(s) && !answersExtra(s), s).toBe(true);
  for (const s of ['nein danke', 'nichts', 'danke, das war alles', 'egal']) expect(answersExtra(s), s).toBe(true);
});

it('takes "auf Arbeit" for a place when there is no such app', async () => {
  expect((await say('Erinnere mich an Tom, wenn ich auf Arbeit bin'))!.said).toContain('hier ankommst: Arbeit');
  expect(extraHears('Erinnere mich an Tom, wenn ich in 10 Minuten nicht fertig bin')).toBe(false);
});

it('hears a mood and a time as they are meant', async () => {
  expect(['Nicht schlecht, sogar richtig gut', 'Gar nicht mal so gut', 'nicht so toll', 'ganz gut'].map(moodOf)).toEqual([4, 2, 2, 4]);
  const now = new Date(2026, 11, 30, 12);
  expect(readWhen('morgen 14.30 Friseur', now)).toMatchObject({ start: new Date(2026, 11, 31, 14, 30), allDay: false, rest: 'Friseur' });
  expect(readWhen('Montag bis Freitag Praktikum', now)).toMatchObject({ start: new Date(2027, 0, 4), end: new Date(2027, 0, 9), allDay: true, rest: 'Praktikum' });
  expect((await say('Trag jeden Montag um 18 Uhr Training ein'))!.said).toContain('jeden Montag');
});
