import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { askAdd, calendar, CALENDAR_KEY, events, sayEvents, type Event } from './calendar';
import type { Answer, Ctx } from './types';

const native = vi.hoisted(() => ({ on: true, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('../phone', async (real) => ({ ...(await real<typeof import('../phone')>()), onNativePhone: () => native.on }));

const ctx = {} as Ctx;
const kept = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), clear: () => kept.clear() });
declare const process: { env: Record<string, string | undefined> }; // Node, which runs the tests
const zone = process.env.TZ;
beforeAll(() => void (process.env.TZ = 'Europe/Berlin'));
afterAll(() => void (process.env.TZ = zone));

const ms = (at: string) => new Date(at).getTime();
const ev = (title: string, start: string, end: string, more: Partial<Event> = {}): Event => ({ id: title, title, start: ms(start), end: ms(end), allDay: false, ...more });
let state: string, list: Event[], cals: unknown[], added: Record<string, unknown>[], asked: { from: number; to: number }[], grant: boolean, result: string;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-30T14:00'), toFake: ['Date'] });
  native.on = true;
  localStorage.clear();
  [state, list, cals, added, asked, grant, result] = ['ready', [], [{ id: '1', name: 'Privat', account: 'a', primary: true }], [], [], true, 'done'];
  native.invoke.mockReset().mockImplementation(async (command: string, args) => {
    const c = command.split('|')[1];
    if (c === 'state') return { state };
    if (c === 'allow') return grant ? ((state = 'ready'), { state }) : { state: 'ask' };
    if (c === 'calendars') return { state, calendars: cals };
    if (c === 'events') return (asked.push(args), state === 'ready' ? { state, events: list.filter((e) => e.start < args.to && e.end > args.from) } : { state });
    if (c === 'add') return (added.push(args), { state: result, calendar: 'Privat', reminder: true });
    throw new Error(c);
  });
});

const say = (s: string) => calendar.answer(s, ctx);
const reply = (a: Answer | null, s: string) => a!.next!(s, ctx);
const entry = () => added.map((a) => [a.title, new Date(a.start as number).toLocaleString('sv'), new Date(a.end as number).toLocaleString('sv'), a.allDay]);

describe('which sentences are mine', () => {
  it.each([
    'Was steht heute an?', 'Was steht morgen an', 'Was steht diese Woche an', 'Was steht am Freitag im Kalender', 'Was habe ich heute vor?', 'Habe ich am Freitag Termine?', 'Hab ich morgen was vor',
    'Welche Termine habe ich nächste Woche', 'Zeig mir meine Termine', 'Wann ist mein nächster Termin?', 'Wann habe ich Zahnarzt?', 'Wann ist mein Zahnarzttermin', 'Trag am Freitag um 15 Uhr Zahnarzt ein',
    'Neuer Termin: Friseur morgen um 10', 'Mach einen Termin mit Tom morgen um 10', 'Erstelle einen Termin', 'Schreib in den Kalender: Montag Müll', 'Schreib Zahnarzt morgen in meinen Kalender',
    'Lösch den Termin', 'Sag den Termin morgen ab', 'Hey Ultron, bitte trag Zahnarzt ein', 'Meine nächsten Termine',
  ])('takes: %s', (s) => expect(calendar.hears(s)).toBe(true));

  it.each([
    'Was ist ein Kalender?', 'Schreib ein Gedicht über Termine', 'Wie trage ich einen Termin ein?', 'Was steht in der Zeitung', 'Was steht auf meiner Aufgabenliste', 'Trag Milch auf die Einkaufsliste ein',
    'Trag in mein Tagebuch ein', 'Erinnere mich morgen um 9 an den Zahnarzt', 'Schreib in Notes: Zahnarzt morgen', 'Schreib Anna zurück: ich habe morgen Zeit', 'Wann ist Ostern?', 'Wann ist die Französische Revolution gewesen?',
    'Wann habe ich das gesagt?', 'Wann habe ich zuletzt trainiert', 'Wann habe ich Feierabend', 'Wie wird das Wetter morgen?', 'Weck mich um 7 Uhr', 'Stell einen Timer auf 10 Minuten', 'Öffne den Kalender',
    'Spiel morgen kommt der Weihnachtsmann', 'Was liegt auf dem Tisch', 'Habe ich Nachrichten von Ravi?', 'Kannst du Milch auf die Einkaufsliste eintragen', 'Das muss ich noch eintragen', 'Mach mir einen Kaffee', 'Lies meine Nachrichten vor', 'Erzähl mir von der Geschichte des Kalenders', 'Was kostet ein Termin beim Anwalt?',
    'Mach ein Foto', 'Mach das Licht an', 'Lösch den Chat', 'Neue Nachricht an Tom', 'Plan mir eine Reise nach Rom', 'Ich habe morgen einen Termin und bin nervös', 'Guten Morgen', 'Was hast du heute vor?',
  ])('leaves: %s', (s) => expect(calendar.hears(s)).toBe(false));
});

describe('reading', () => {
  it('says what is on today, from now on', async () => {
    list = [ev('Früh', '2026-12-30T08:00', '2026-12-30T09:00'), ev('Zahnarzt', '2026-12-30T15:30', '2026-12-30T16:00', { place: 'Praxis' })];
    expect(await say('Was steht heute an?')).toEqual({ said: 'Heute hast du einen Termin. Um 15 Uhr 30: Zahnarzt, Praxis.', own: true });
    expect(asked[0]).toEqual({ from: ms('2026-12-30T14:00'), to: ms('2026-12-31T00:00') });
  });
  it('names the days of a longer stretch, and says when it is empty', async () => {
    list = [ev('Urlaub', '2026-12-31T00:00', '2027-01-02T00:00', { allDay: true })];
    expect((await say('Was steht diese Woche an'))!.said).toBe('Diese Woche hast du einen Termin. Donnerstag, 31.12. ganztägig: Urlaub.');
    list = [];
    expect((await say('Habe ich am Freitag Termine?'))!.said).toBe('Übermorgen steht nichts in deinem Kalender.');
    expect((await say('Wann ist mein nächster Termin'))!.said).toContain('nichts');
  });
  it('reads at most six, and a title is only text', () => {
    const many = Array.from({ length: 8 }, (_, i) => ev(`T${i}\n‮x`, `2027-01-01T1${i}:00`, `2027-01-01T1${i}:30`));
    const said = sayEvents(many, 'am Freitag');
    expect(said).toContain('8 Termine');
    expect(said).toContain('Und 2 weitere.');
    expect(said).not.toMatch(/[\n‮]/);
  });
  it('finds the next one and one by name in the coming year', async () => {
    list = [ev('Friseur', '2027-01-04T10:00', '2027-01-04T11:00'), ev('Zahnarzt Dr. Weiß', '2027-06-01T09:15', '2027-06-01T10:00')];
    expect((await say('Wann ist mein nächster Termin?'))!.said).toBe('Dein nächster Termin ist Friseur, am Montag, 4. Januar 2027, um 10 Uhr.');
    expect((await say('Wann habe ich Zahnarzt?'))!.said).toBe('Zahnarzt Dr. Weiß: am Dienstag, 1. Juni 2027, um 9 Uhr 15.');
    expect((await say('Wann habe ich den Termin beim Zahnarzt'))!.said).toContain('1. Juni');
    expect((await say('Wann habe ich Yoga'))!.said).toBe('Yoga finde ich im kommenden Jahr nicht in deinem Kalender.');
  });
  it('asks before Android is asked, and never by itself', async () => {
    state = 'ask';
    expect(await events(new Date(), new Date())).toBe('ask');
    const a = await say('Was steht heute an');
    expect(a!.said).toContain('Soll ich Android danach fragen?');
    expect(native.invoke.mock.calls.some((c) => c[0].endsWith('allow'))).toBe(false);
    expect((await reply(a, 'ja'))!.said).toBe('Heute steht nichts in deinem Kalender.');
  });
  it('says so when it may not, or there is none', async () => {
    state = 'ask';
    grant = false;
    expect((await reply(await say('Was steht heute an'), 'ja'))!.said).toContain('Ohne Erlaubnis');
    expect(await reply(await say('Was steht heute an'), 'was ist los')).toBeNull();
    native.on = false;
    expect(await events(new Date(), new Date())).toBe('none');
    expect((await say('Was steht heute an'))!.said).toBe('Auf diesem Gerät finde ich keinen Kalender.');
  });
});

describe('adding', () => {
  it('asks first and writes only after a yes', async () => {
    localStorage.setItem(CALENDAR_KEY, '1');
    const a = await say('Trag am Freitag um 15 Uhr Zahnarzt ein');
    expect(a).toMatchObject({ said: 'Soll ich eintragen: Zahnarzt, übermorgen um 15 Uhr?', own: true });
    expect(added).toEqual([]);
    expect((await reply(a, 'ja'))!.said).toBe('Eingetragen: Zahnarzt, übermorgen um 15 Uhr.');
    expect(entry()).toEqual([['Zahnarzt', '2027-01-01 15:00:00', '2027-01-01 16:00:00', false]]);
    expect(added[0]).toMatchObject({ calendar: '1', place: '' });
  });
  it('writes nothing after a no or anything unclear', async () => {
    const a = await say('Neuer Termin: Friseur morgen um 10');
    expect((await reply(a, 'nein'))!.said).toBe('Okay, ich trage nichts ein.');
    expect((await reply(a, 'Nein, bitte nicht eintragen'))!.said).toBe('Okay, ich trage nichts ein.');
    expect(await reply(a, 'vielleicht')).toBeNull();
    expect(await reply(a, 'Wie ist das Wetter morgen?')).toBeNull();
    expect(added).toEqual([]);
  });
  it.each([
    ['Ja, aber um 16 Uhr', '2027-01-01 16:00:00'],
    ['nein, um 16 Uhr', '2027-01-01 16:00:00'],
    ['lieber am Samstag', '2027-01-02 15:00:00'],
    ['nicht Freitag, sondern Montag um halb vier', '2027-01-04 15:30:00'],
  ])('changes with "%s" and asks again', async (change, start) => {
    const again = await reply(await say('Trag am Freitag um 15 Uhr Zahnarzt ein'), change);
    expect(again!.said).toMatch(/^Soll ich eintragen: Zahnarzt/);
    expect(added).toEqual([]);
    await reply(again, 'ja');
    expect(entry()[0][1]).toBe(start);
  });
  it.each([
    ['Mach einen Termin mit Tom morgen um 10', 'Termin mit Tom', '2026-12-31 10:00:00', false],
    ['Mach mir morgen um 10 einen Termin mit Tom', 'Termin mit Tom', '2026-12-31 10:00:00', false],
    ['Kannst du morgen um 10 Zahnarzt eintragen', 'Zahnarzt', '2026-12-31 10:00:00', false],
    ['Trag in den Kalender ein: Freitag 10 Uhr Bank', 'Bank', '2027-01-01 10:00:00', false],
    ['Trag für morgen um 9 einen Termin Zahnarzt ein', 'Zahnarzt', '2026-12-31 09:00:00', false],
    ['Erstelle mir bitte einen Termin beim Zahnarzt am 3.1. um halb vier', 'Termin beim Zahnarzt', '2027-01-03 15:30:00', false],
    ['Schreib in den Kalender: am Montag Müll rausbringen', 'Müll rausbringen', '2027-01-04 00:00:00', true],
    ['Trag Oma Geburtstag am 24.12. in den Kalender ein', 'Oma Geburtstag', '2027-12-24 00:00:00', true],
    ['Schreib Elternabend morgen um 19 Uhr in meinen Kalender', 'Elternabend', '2026-12-31 19:00:00', false],
  ])('%s', async (said, title, start, allDay) => {
    await reply(await say(said), 'ja');
    expect(entry()[0]).toMatchObject([title, start, expect.any(String), allDay]);
  });
  it('asks for the day and for the name', async () => {
    let a = await say('Erstelle einen Termin');
    expect(a!.said).toBe('An welchem Tag und um wie viel Uhr?');
    a = await reply(a, 'am Montag um 9');
    expect(a!.said).toBe('Wie soll der Termin heißen?');
    a = await reply(a, 'Werkstatt');
    expect(a!.said).toContain('Werkstatt, am Montag');
    a = await say('Trag Zahnarzt ein');
    expect((await reply(a, 'übermorgen um 8'))!.said).toContain('Zahnarzt, übermorgen um 8 Uhr');
    expect(await reply(a, 'keine Ahnung')).toBeNull();
    expect(added).toEqual([]);
  });
  it('does not make up a day that does not exist', async () => {
    const a = await say('Trag Zahnarzt am 31. April ein');
    expect((await reply(a, 'am Montag'))!.said).toContain('Zahnarzt, am Montag, 4. Januar 2027, ganztägig');
  });
  it('tells what is there already', async () => {
    list = [ev('Sport', '2027-01-01T14:30', '2027-01-01T15:30')];
    expect((await say('Trag am Freitag um 15 Uhr Zahnarzt ein'))!.said).toContain('Um die Zeit hast du schon: Sport, um 14 Uhr 30.');
  });
  it('is honest about a calendar it cannot write to, and about a failure', async () => {
    result = 'failed';
    const a = await askAdd({ title: 'X', start: new Date('2027-01-01T10:00'), allDay: false });
    expect((await reply(a, 'ja'))!.said).toContain('nicht geklappt');
    cals = [];
    const none = await askAdd({ title: 'X', start: new Date('2027-01-01T10:00'), allDay: false });
    expect(none.said).toContain('keinen Kalender, in den ich schreiben darf');
    expect(none.next).toBeUndefined();
  });
  it('does not delete', async () => {
    expect((await say('Lösch den Termin morgen'))!.said).toContain('Kalender-App');
    expect(added).toEqual([]);
  });
});
