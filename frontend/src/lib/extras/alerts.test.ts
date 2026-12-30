import { beforeEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ calls: [] as [string, unknown][], notes: false, allow: true }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (c: string, a: unknown) => {
    native.calls.push([c.split('|')[1], a]);
    if (c.endsWith('|allow')) native.notes = native.allow;
    return { notes: native.notes };
  },
}));
vi.mock('../phone', async (real) => ({ ...(await real<object>()), onNativePhone: () => true }));
import { SCHOOL_KEY } from '../school/school';
import { agenda } from './agenda';
import { alarms, alerts } from './alerts';
import { addTasks, readTasks, saveTasks } from './tasks';
import type { Answer, Hooks } from './types';

const kept = new Map<string, string>();
const now = new Date(2027, 0, 6, 12); // a Wednesday
const show = (l = alerts(now)) => l.map((a) => `${new Date(a.at).toLocaleString('sv').slice(5, 16)} ${a.title} | ${a.text.replace(/\n/g, ' + ')} > ${a.page}`);
beforeEach(() => {
  kept.clear();
  Object.assign(native, { calls: [], notes: false, allow: true });
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
});

it('appointments: before each time, also the repeated ones', () => {
  agenda.save([
    { id: 'a', title: 'Zahnarzt', start: '2027-01-07T15:00', place: 'Markt 1', warn: [30, 1440] },
    { id: 'b', title: 'Training', start: '2027-01-04T18:00', repeat: { every: 'week', step: 1 }, skip: ['2027-01-18'], warn: [0] },
    { id: 'c', title: 'Ohne', start: '2027-01-07T10:00' },
    { id: 'd', title: 'Vorbei', start: '2027-01-06T12:10', warn: [30] },
    { id: 'e', title: 'Geburtstag', start: '2027-01-08', warn: [1440] },
  ]);
  expect(show()).toEqual([
    '01-06 15:00 Zahnarzt | Morgen um 15 Uhr, Markt 1 > calendar',
    '01-07 08:00 Geburtstag | Morgen > calendar',
    '01-07 14:30 Zahnarzt | Heute um 15 Uhr, Markt 1 > calendar',
    '01-11 18:00 Training | Heute um 18 Uhr > calendar',
    '01-25 18:00 Training | Heute um 18 Uhr > calendar',
  ]);
});

it('tasks: the evening before in one, homework once more, done ones not', () => {
  addTasks([{ text: 'S. 42', due: '2027-01-08', subject: 'Mathe' }, { text: 'Müll', due: '2027-01-08' }, { text: 'Referat', due: '2027-01-07T18:00' }, { text: 'Fertig', due: '2027-01-08' }, 'Ohne Datum']);
  saveTasks(readTasks().map((t) => (t.text === 'Fertig' ? { ...t, done: 1 } : t)));
  expect(show()).toEqual([
    '01-06 17:00 Bis morgen fertig | Referat > tasks',
    '01-07 08:00 Heute fällig | Referat > tasks',
    '01-07 17:00 Referat | Muss bis 18 Uhr fertig sein. > tasks',
    '01-07 17:00 2 Aufgaben bis morgen | Mathe: S. 42 + Müll > tasks',
    '01-07 20:00 Noch eine Hausaufgabe offen | Mathe: S. 42 > homework',
    '01-08 08:00 Heute fällig | Müll > tasks',
  ]);
});

it('exams: a week before and the day before', () => {
  kept.set(SCHOOL_KEY, JSON.stringify({ lessons: [], exams: [{ id: '1', subject: 'Englisch', date: '2027-01-15', from: '09:25', name: '', text: '' }] }));
  expect(show()).toEqual(['01-08 17:00 Klausur Englisch in einer Woche | 15.01., 09:25 Uhr > calendar', '01-14 17:00 Klausur Englisch morgen | 15.01., 09:25 Uhr > calendar']);
});

it('asks once for the permission, and only when there is something', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { setTimeout, setInterval, addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} });
  const said: Answer[] = [];
  const h = { answer: (a: Answer) => said.push(a) } as unknown as Hooks;
  const run = async () => { const stop = alarms.listen!(h); await vi.advanceTimersByTimeAsync(1000); (stop as () => void)(); };
  await run();
  expect(said).toEqual([]);
  const soon = new Date(Date.now() + 5 * 24 * 3_600_000).toLocaleDateString('sv');
  addTasks([{ text: 'x', due: soon }]);
  await run();
  expect(said).toHaveLength(1);
  expect(native.calls.some(([c]) => c === 'allow')).toBe(false);
  expect((await said[0].next!('ja', {} as never))!.said).toContain('Danke');
  expect(native.calls.some(([c]) => c === 'allow')).toBe(true);
  addTasks([{ text: 'y', due: soon }]);
  native.notes = false;
  await run();
  expect(said).toHaveLength(1);
  vi.useRealTimers();
});
