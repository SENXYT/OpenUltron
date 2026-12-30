import { beforeEach, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ synced: false, state: 'ready', events: [] as any[], asked: [] as string[] }));
vi.mock('../phone', async (orig) => ({ ...(await orig<object>()), onNativePhone: () => true, isSynced: () => phone.synced }));
vi.mock('@tauri-apps/api/core', () => ({
  Channel: class {},
  invoke: async (c: string, a: { kind?: string }) => {
    phone.asked.push(c);
    if (c.endsWith('|events')) return { state: phone.state, events: phone.events };
    if (a?.kind === 'news') return { page: '' };
    return { said: 'Dein Akku ist bei 80 Prozent.' };
  },
}));

import { morning } from './morning';
import { addTasks } from './tasks';
import type { Ctx } from './types';

const ctx: Ctx = { own: false, signal: new AbortController().signal, ai: async () => '', gemma: async () => false, show: () => undefined };
const say = (s: string) => morning.answer(s, ctx);
const at = (h: number, title: string) => ({ id: title, title, start: new Date(2026, 11, 30, h).getTime(), end: new Date(2026, 11, 30, h + 1).getTime(), allDay: false });
let kept: Map<string, string>;
const prefs = (p: object) => kept.set('ultron.phone.brief', JSON.stringify(p));
beforeEach(() => {
  kept = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
  vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
  vi.useFakeTimers({ now: new Date(2026, 11, 30, 7, 0), toFake: ['Date'] });
  Object.assign(phone, { synced: false, state: 'ready', events: [], asked: [] });
  prefs({ weather: false, news: false });
});

it.each(['Morgenbriefing', 'Ultron, lies mir mein Briefing vor', 'morning brief', 'Wie sieht mein Tag aus?'])('takes "%s"', (s) => expect(morning.hears(s)).toBe(true));
it.each(['Guten Morgen', 'Was ist ein Briefing?', 'Schreib ein Briefing für das Team', 'Wie sieht ein guter Tag aus?'])('leaves "%s"', (s) => expect(morning.hears(s)).toBe(false));

it('answers "Guten Morgen" only when switched on, and only in the morning', () => {
  prefs({ hello: true });
  expect(morning.hears('Guten Morgen Ultron')).toBe(true);
  expect(morning.hears('Guten Morgen')).toBe(true);
  for (const h of [3, 11, 20]) {
    vi.setSystemTime(new Date(2026, 11, 30, h, 0));
    expect(morning.hears('Guten Morgen Ultron')).toBe(false);
  }
});

it('lets a linked PC give its own brief', () => {
  phone.synced = true;
  expect(morning.hears('Morgenbriefing')).toBe(false);
});

it('says what is still to come today and your tasks, in the tablet’s own voice', async () => {
  phone.events = [at(6, 'Vorbei'), at(9, 'Arzt'), at(10, 'Büro'), at(12, 'Essen'), at(15, 'Sport'), at(18, 'Kino')];
  addTasks(['Milch']);
  const a = await say('Wie sieht mein Tag aus?');
  expect(a!.own).toBe(true);
  expect(a!.said).toBe('Guten Morgen. Heute ist Mittwoch, 30. Dezember. Heute hast du noch 5 Termine. Die nächsten vier: Um 9 Uhr: Arzt. Um 10 Uhr: Büro. Um 12 Uhr: Essen. Um 15 Uhr: Sport. Auf deiner Liste steht noch: Milch.');
});

it('leaves out what is switched off or not allowed, without asking', async () => {
  addTasks(['Milch']);
  prefs({ weather: false, news: false, events: false, tasks: false });
  expect((await say('Morgenbriefing'))!.said).toBe('Guten Morgen. Heute ist Mittwoch, 30. Dezember.');
  expect(phone.asked.filter((c) => c.includes('calendar'))).toEqual([]);
  prefs({ weather: false, news: false });
  phone.state = 'ask';
  expect((await say('Morgenbriefing'))!.said).toBe('Guten Morgen. Heute ist Mittwoch, 30. Dezember. Auf deiner Liste steht noch: Milch.');
  expect(phone.asked.filter((c) => c.endsWith('|allow'))).toEqual([]);
});
