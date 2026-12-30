import { beforeEach, expect, it, vi } from 'vitest';

type Args = Record<string, unknown>;
const native = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown>][], on: {} as Record<string, (a: Record<string, unknown>) => unknown> }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (c: string, a: Args) => {
    const name = c.split('|')[1];
    native.calls.push([name, a]);
    return native.on[name]?.(a);
  },
}));
vi.mock('../phone', async (real) => ({ ...(await real<object>()), onNativePhone: () => true }));
import { placeName, remind, thought, wish } from './remind';
import type { Ctx, Hooks } from './types';

const ctx = { show: vi.fn() } as unknown as Ctx;
const ALL = { notes: true, place: 'ready', pilot: true, live: true };
beforeEach(() => {
  native.calls = [];
  native.on = { state: () => ALL, allow: () => ALL, put: (a) => ({ state: 'done', name: a.app || a.place }), here: () => ({ state: 'done' }), list: () => ({ rules: [], places: [] }) };
});
const puts = () => native.calls.filter(([c]) => c === 'put').map(([, a]) => a);

it.each([
  ['Erinnere mich an die Hausaufgaben, wenn ich YouTube öffne', { app: 'YouTube', text: 'Denk an die Hausaufgaben' }],
  ['erinnere mich wenn ich youtube öffne an die hausaufgaben', { app: 'youtube', text: 'Denk an die hausaufgaben' }],
  ['Wenn ich WhatsApp öffne, erinnere mich daran, Tom zu antworten', { app: 'WhatsApp', text: 'Denk daran, Tom zu antworten' }],
  ['Ultron, erinnere mich daran, Pause zu machen, wenn ich in TikTok bin', { app: 'TikTok', maybe: 'TikTok', text: 'Denk daran, Pause zu machen' }],
  ['Erinnere mich immer, wenn ich Netflix starte, an meine Aufgaben', { app: 'Netflix', always: true, text: 'Denk an deine Aufgaben' }],
  ['Erinnere mich zu Hause an die Wäsche', { place: 'Zuhause', text: 'Denk an die Wäsche' }],
  ['Erinnere mich an die Wäsche, wenn ich nach Hause komme', { place: 'Zuhause', text: 'Denk an die Wäsche' }],
  ['Erinnere mich, wenn ich bei der Arbeit bin, daran, Tom zu fragen', { place: 'Arbeit', text: 'Denk daran, Tom zu fragen' }],
  ['Erinnere mich in der Schule an das Buch', { place: 'Schule', text: 'Denk an das Buch' }],
  ['Erinnere mich an den Schlüssel, wenn ich das Haus verlasse', { place: 'Zuhause', leave: true, text: 'Denk an den Schlüssel' }],
  ['Kannst du mich an den Schlüssel erinnern, wenn ich losgehe', { place: 'Zuhause', leave: true, text: 'Denk an den Schlüssel' }],
  ['Wenn ich von der Arbeit komme, erinnere mich ans Brot', { place: 'Arbeit', leave: true, text: 'Denk ans Brot' }],
  ['Erinnere mich, wenn ich zu Hause bin', { place: 'Zuhause', text: '' }],
  ['Erinnere mich in 10 Minuten an die Pizza', null],
  ['Erinnere mich um 7 daran, Mama anzurufen', null],
  ['Erinnere mich morgen um 9 an den Müll', null],
  ['Erinnere mich am Montag an den Müll', null],
  ['Erinnere mich daran, wenn ich fertig bin, aufzuräumen', null],
  ['Erinnere mich um 8 daran, zu Hause anzurufen', null],
  ['Woran erinnert dich das?', null],
])('%s', (said, want) => {
  const got = wish(said);
  if (!want) expect(got).toBeNull();
  else expect(got).toEqual({ always: false, ...want });
});

it('names places', () => {
  for (const [said, name] of [['zu Hause', 'Zuhause'], ['meine Wohnung', 'Zuhause'], ['bei der Arbeit', 'Arbeit'], ['im Büro', 'Büro'], ['Fitnessstudio', 'Fitnessstudio'], ['in die Schule', 'Schule']]) expect(placeName(said), said).toBe(name);
  expect(thought('dass ich los muss')).toBe('Erinnerung: dass ich los muss');
});

it('keeps one for an app and says what is still missing', async () => {
  native.on.state = () => ({ ...ALL, pilot: false });
  const a = await remind.answer('Erinnere mich an die Pause, wenn ich YouTube öffne', ctx);
  expect(puts()).toEqual([{ text: 'Denk an die Pause', app: 'YouTube', place: '', leave: false, always: false }]);
  expect(a!.said).toContain('wenn du YouTube öffnest');
  expect(a!.said).toContain('Pilot');
  native.on.put = () => ({ state: 'noapp' });
  expect((await remind.answer('Erinnere mich an die Pause, wenn ich Blubb öffne', ctx))!.said).toContain('finde ich auf dem Tablet nicht');
});

it('asks for the position in words before Android does', async () => {
  native.on.state = () => ({ ...ALL, place: 'ask' });
  const a = await remind.answer('Erinnere mich zu Hause an die Wäsche', ctx);
  expect(native.calls.map(([c]) => c)).toEqual(['state']);
  expect((await a!.next!('nein', ctx))!.said).toContain('ohne Orte');
  native.on.allow = () => ({ ...ALL, place: 'rough' });
  expect((await a!.next!('ja', ctx))!.said).toContain('genauen Standort');
  expect(puts()).toEqual([]);
  native.on.allow = () => ((native.on.state = () => ALL), ALL);
  expect((await a!.next!('ja', ctx))!.said).toContain('wenn du nach Hause kommst');
  expect(puts()).toHaveLength(1);
});

it('learns a place it does not know, if you are there', async () => {
  let known = false;
  native.on.put = () => (known ? { state: 'done', name: 'Arbeit' } : { state: 'noplace' });
  native.on.here = () => ((known = true), { state: 'done' });
  const a = await remind.answer('Erinnere mich an Tom, wenn ich bei der Arbeit bin', ctx);
  expect(a!.said).toContain('Bist du gerade dort?');
  expect((await a!.next!('nein', ctx))!.said).toContain('Merk dir diesen Ort als Arbeit');
  expect((await a!.next!('ja', ctx))!.said).toContain('Denk an Tom');
  native.on.here = () => ({ state: 'off' });
  expect((await remind.answer('Hier ist zu Hause', ctx))!.said).toContain('ausgeschaltet');
  native.on.here = () => ({ state: 'done' });
  expect((await remind.answer('Merk dir diesen Ort als Fitnessstudio', ctx))!.said).toContain('Hier ist Fitnessstudio');
});

it('asks what for, and shows the list', async () => {
  const a = await remind.answer('Erinnere mich, wenn ich zu Hause bin', ctx);
  await a!.next!('Blumen gießen', ctx);
  expect(puts()[0].text).toBe('Erinnerung: Blumen gießen');
  for (const s of ['Zeig mir meine Erinnerungen', 'Welche Erinnerungen habe ich?', 'Lösch die Erinnerung an die Wäsche']) expect(remind.hears(s), s).toBe(true);
  for (const s of ['Hier ist es kalt', 'Hier ist die Liste', 'Merk dir, dass ich Tee mag', 'Lösch alle Wecker']) expect(remind.hears(s), s).toBe(false);
});

it('says what is due, and starts the check you tapped', async () => {
  const due = [{ kind: 'reminder', text: 'Denk an Tom' }, { kind: 'daily', id: 'evening' }, { kind: 'daily', id: 'morning' }, { kind: 'gone' }];
  native.on.next = () => due.shift();
  const h = { answer: vi.fn(), ask: vi.fn() };
  remind.listen!(h as unknown as Hooks);
  await vi.waitFor(() => expect(due).toEqual([]));
  expect(h.answer.mock.calls).toEqual([[{ said: 'Denk an Tom', own: true }]]);
  expect(h.ask.mock.calls).toEqual([['Abend-Check'], ['Morgenbriefing']]);
});
