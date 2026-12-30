import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { agenda, items, occurrences, type Entry } from './agenda';
import { askAdd, calendar, events, sayEvents, type Event } from './calendar';
import { addTasks } from './tasks';
import type { Answer, Ctx } from './types';

const native = vi.hoisted(() => ({ on: true, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('../phone', async (real) => ({ ...(await real<typeof import('../phone')>()), onNativePhone: () => native.on }));

const shown = vi.fn();
const ctx = { show: shown } as unknown as Ctx;
const kept = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k), clear: () => kept.clear() });
declare const process: { env: Record<string, string | undefined> }; // Node, which runs the tests
const zone = process.env.TZ;
beforeAll(() => void (process.env.TZ = 'Europe/Berlin'));
afterAll(() => void (process.env.TZ = zone));

const ms = (at: string) => new Date(at).getTime();
const ev = (title: string, start: string, end: string, more: Partial<Event> = {}): Event => ({ id: title, title, start: ms(start), end: ms(end), allDay: false, ...more });
let state: string, list: Event[], asked: { from: number; to: number }[];
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-30T14:00'), toFake: ['Date'] });
  native.on = true;
  localStorage.clear();
  shown.mockReset();
  [state, list, asked] = ['ready', [], []];
  native.invoke.mockReset().mockImplementation(async (command: string, args) => {
    const c = command.split('|')[1];
    if (c === 'state') return { state };
    if (c === 'events') return (asked.push(args), state === 'ready' ? { state, events: list.filter((e) => e.start < args.to && e.end > args.from) } : { state });
    throw new Error(c); // nothing else: the Android calendar is only read
  });
});

const say = (s: string) => calendar.answer(s, ctx);
const reply = (a: Answer | null, s: string) => a!.next!(s, ctx);
const entries = () => agenda.read().map((e) => [e.title, e.start]);
const spans = () => agenda.read().map((e) => [e.title, e.start, e.end]);
const keep = (...list: (Partial<Entry> & { title: string; start: string })[]) => agenda.save(list.map((e) => ({ id: e.title, ...e })));

describe('which sentences are mine', () => {
  it.each([
    'Was steht heute an?', 'Was steht morgen an', 'Was steht diese Woche an', 'Was steht am Freitag im Kalender', 'Was habe ich heute vor?', 'Habe ich am Freitag Termine?', 'Hab ich morgen was vor',
    'Welche Termine habe ich nächste Woche', 'Zeig mir meine Termine', 'Wann ist mein nächster Termin?', 'Wann habe ich Zahnarzt?', 'Wann ist mein Zahnarzttermin', 'Trag am Freitag um 15 Uhr Zahnarzt ein',
    'Neuer Termin: Friseur morgen um 10', 'Mach einen Termin mit Tom morgen um 10', 'Erstelle einen Termin', 'Schreib in den Kalender: Montag Müll', 'Schreib Zahnarzt morgen in meinen Kalender',
    'Lösch den Termin', 'Sag den Termin morgen ab', 'Hey Ultron, bitte trag Zahnarzt ein', 'Meine nächsten Termine', 'Öffne den Kalender', 'Zeig mir den Kalender',
    'Trag jeden Montag um 18 Uhr Training ein', 'Verschieb den Zahnarzt auf Freitag um 10', 'Verschieb Training heute auf 19 Uhr', 'Nenn den Termin morgen um', 'Lösch den Zahnarzt-Termin',
  ])('takes: %s', (s) => expect(calendar.hears(s)).toBe(true));

  it.each([
    'Was ist ein Kalender?', 'Schreib ein Gedicht über Termine', 'Wie trage ich einen Termin ein?', 'Was steht in der Zeitung', 'Was steht auf meiner Aufgabenliste', 'Trag Milch auf die Einkaufsliste ein',
    'Trag in mein Tagebuch ein', 'Erinnere mich morgen um 9 an den Zahnarzt', 'Schreib in Notes: Zahnarzt morgen', 'Schreib Anna zurück: ich habe morgen Zeit', 'Wann ist Ostern?', 'Wann ist die Französische Revolution gewesen?',
    'Wann habe ich das gesagt?', 'Wann habe ich zuletzt trainiert', 'Wann habe ich Feierabend', 'Wie wird das Wetter morgen?', 'Weck mich um 7 Uhr', 'Stell einen Timer auf 10 Minuten', 'Öffne die Kalender-App', 'Öffne Google Kalender', 'Starte die Kalender App',
    'Lösch alle meine Erinnerungen', 'Lösch Milch', 'Streich Milch von der Liste', 'Verschieb die Aufgabe auf morgen', 'Nenn mich Tom', 'Rechne das in Euro um', 'Sag Tom ab',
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
  it('needs neither the permission nor an Android calendar, and never asks for it', async () => {
    for (const s of ['ask', 'none']) {
      state = s;
      expect(await events(new Date(), new Date())).toBe(s);
      expect((await say('Was steht heute an'))!.said).toBe('Heute steht nichts in deinem Kalender.');
    }
    native.on = false;
    keep({ title: 'Zahnarzt', start: '2026-12-30T15:00' });
    expect((await say('Was steht heute an'))!.said).toBe('Heute hast du einen Termin. Um 15 Uhr: Zahnarzt.');
    expect(await items(new Date('2026-12-30T00:00'), new Date('2026-12-31T00:00'))).toMatchObject([{ kind: 'entry', title: 'Zahnarzt' }]);
    expect(native.invoke.mock.calls.every((c) => c[0].endsWith('events') || c[0].endsWith('state'))).toBe(true);
  });
  it('has appointments, exams, what is due and school in short', async () => {
    const lesson = (from: string, to: string, subject: string, kind = 'normal') => ({ date: '2027-01-04', from, to, subject, name: subject, room: 'R1', kind, info: '' });
    kept.set('ultron.phone.school', JSON.stringify({ lessons: [lesson('07:35', '08:20', 'Mathe'), lesson('08:25', '09:10', 'Mathe'), lesson('09:30', '10:15', 'Bio', 'cancelled'), lesson('12:25', '13:10', 'Deutsch')], exams: [{ id: '1', subject: 'Englisch', date: '2027-01-04', from: '08:00', name: '', text: '' }] }));
    addTasks([{ text: 'Referat', due: '2027-01-04' }]);
    expect((await say('Was steht am Montag an'))!.said).toBe('Am Montag, 4. Januar 2027 hast du einen Termin. Um 8 Uhr: Klausur Englisch. Fällig: Referat. Am Montag, 4. Januar 2027 hast du Schule von 7 Uhr 35 bis 13 Uhr 10. Bio fällt aus.');
    const got = await items(new Date('2027-01-04T00:00'), new Date('2027-01-05T00:00'));
    expect(got.filter((x) => x.kind === 'lesson').map((x) => [x.title, new Date(x.start).getHours(), new Date(x.end).getHours(), x.off])).toEqual([['Mathe', 7, 9, false], ['Bio', 9, 10, true], ['Deutsch', 12, 13, false]]);
  });
  it('shows an appointment only once when both calendars have it', async () => {
    list = [ev('zahnarzt', '2026-12-30T15:00', '2026-12-30T16:00'), ev('Kino', '2026-12-30T20:00', '2026-12-30T22:00')];
    keep({ title: 'Zahnarzt', start: '2026-12-30T15:00' });
    expect((await items(new Date('2026-12-30T00:00'), new Date('2026-12-31T00:00'))).map((x) => [x.kind, x.title])).toEqual([['entry', 'Zahnarzt'], ['device', 'Kino']]);
  });
  it('shows the page', async () => {
    await say('Öffne den Kalender');
    expect(shown).toHaveBeenCalledWith('calendar');
  });
});

describe('adding', () => {
  it('writes at once, with a reminder, and takes it back when told', async () => {
    const a = await say('Trag morgen um 15 Uhr Zahnarzt ein');
    expect(a).toMatchObject({ said: 'Eingetragen: Zahnarzt, morgen um 15 Uhr.', own: true, soft: true });
    expect(agenda.read()).toMatchObject([{ title: 'Zahnarzt', start: '2026-12-31T15:00', warn: [30] }]);
    expect((await reply(a, 'Rückgängig'))!.said).toContain('rückgängig');
    expect(agenda.read()).toEqual([]);
  });
  it.each([
    ['nein, um 16 Uhr', '2027-01-01T16:00'],
    ['Ja, aber um 16 Uhr', '2027-01-01T16:00'],
    ['nein, am Samstag', '2027-01-02T15:00'],
    ['nicht Freitag, sondern Montag um halb vier', '2027-01-04T15:30'],
    ['Verschieb ihn auf 17 Uhr', '2027-01-01T17:00'],
  ])('changes it right away with "%s"', async (change, start) => {
    const a = await reply(await say('Trag am Freitag um 15 Uhr Zahnarzt ein'), change);
    expect(a!.said).toMatch(/^Geändert: Zahnarzt/);
    expect(entries()).toMatchObject([['Zahnarzt', start]]);
    await reply(a, 'doch nicht');
    expect(entries()).toMatchObject([['Zahnarzt', '2027-01-01T15:00']]);
  });
  it('asks before a bare "nein" removes it, and leaves other sentences alone', async () => {
    const a = await say('Trag am Freitag um 15 Uhr Zahnarzt ein');
    for (const other of ['Was steht morgen an?', 'ja', 'Wie ist das Wetter?', 'danke']) expect(await reply(a, other), other).toBeNull();
    const sure = await reply(a, 'nein');
    expect(sure!.said).toContain('entfernen?');
    expect(agenda.read()).toHaveLength(1);
    await reply(sure, 'ja');
    expect(agenda.read()).toEqual([]);
  });
  it.each([
    ['Mach einen Termin mit Tom morgen um 10', 'Termin mit Tom', '2026-12-31T10:00'],
    ['Mach mir morgen um 10 einen Termin mit Tom', 'Termin mit Tom', '2026-12-31T10:00'],
    ['Kannst du morgen um 10 Zahnarzt eintragen', 'Zahnarzt', '2026-12-31T10:00'],
    ['Trag in den Kalender ein: Freitag 10 Uhr Bank', 'Bank', '2027-01-01T10:00'],
    ['Trag für morgen um 9 einen Termin Zahnarzt ein', 'Zahnarzt', '2026-12-31T09:00'],
    ['Erstelle mir bitte einen Termin beim Zahnarzt am 3.1. um halb vier', 'Termin beim Zahnarzt', '2027-01-03T15:30'],
    ['Schreib in den Kalender: am Montag Müll rausbringen', 'Müll rausbringen', '2027-01-04'],
    ['Trag Oma Geburtstag am 24.12. in den Kalender ein', 'Oma Geburtstag', '2027-12-24'],
    ['Schreib Elternabend morgen um 19 Uhr in meinen Kalender', 'Elternabend', '2026-12-31T19:00'],
  ])('%s', async (said, title, start) => {
    expect((await say(said))!.said).toMatch(/^Eingetragen: /);
    expect(entries()).toMatchObject([[title, start]]);
  });
  it('asks for the day and for the name', async () => {
    let a = await say('Erstelle einen Termin');
    expect(a!.said).toBe('An welchem Tag und um wie viel Uhr?');
    a = await reply(a, 'am Montag um 9');
    expect(a!.said).toBe('Wie soll der Termin heißen?');
    expect(agenda.read()).toEqual([]);
    a = await reply(a, 'Werkstatt');
    expect(a!.said).toContain('Eingetragen: Werkstatt, am Montag');
    a = await say('Trag Zahnarzt ein');
    expect(await reply(a, 'keine Ahnung')).toBeNull();
    expect((await reply(a, 'übermorgen um 8'))!.said).toContain('Zahnarzt, übermorgen um 8 Uhr');
  });
  it('does not make up a day that does not exist', async () => {
    const a = await say('Trag Zahnarzt am 31. April ein');
    expect((await reply(a, 'am Montag'))!.said).toContain('Zahnarzt, am Montag, 4. Januar 2027, ganztägig');
  });
  it('tells what is there already, a lesson too, and not twice', async () => {
    list = [ev('Sport', '2027-01-01T14:30', '2027-01-01T15:30')];
    expect((await say('Trag am Freitag um 15 Uhr Zahnarzt ein'))!.said).toContain('Um die Zeit hast du schon: Sport, um 14 Uhr 30.');
    expect((await say('Trag am Freitag um 15 Uhr Zahnarzt ein'))!.said).toContain('schon eingetragen');
    expect(agenda.read()).toHaveLength(1);
    kept.set('ultron.phone.school', JSON.stringify({ lessons: [{ date: '2027-01-04', from: '09:30', to: '10:15', subject: 'M', name: 'Mathe', room: '', kind: 'normal', info: '' }] }));
    expect((await say('Trag am Montag um 10 Uhr Arzt ein'))!.said).toContain('Schule, Mathe, um 9 Uhr 30');
  });
  it('askAdd (for what was read) asks first and writes only after a yes', async () => {
    const found = { title: 'X', start: new Date('2027-01-01T10:00'), allDay: false };
    const a = await askAdd(found);
    expect(a.said).toBe('Soll ich eintragen: X, übermorgen um 10 Uhr?');
    expect((await reply(a, 'nein'))!.said).toBe('Okay, ich trage nichts ein.');
    expect(await reply(a, 'Wie ist das Wetter morgen?')).toBeNull();
    expect((await reply(a, 'nein, um 16 Uhr'))!.said).toContain('um 16 Uhr?');
    expect(agenda.read()).toEqual([]);
    const done = await reply(a, 'Ja');
    expect(done).toEqual({ said: 'Eingetragen: X, übermorgen um 10 Uhr.', own: true });
    expect(entries()).toMatchObject([['X', '2027-01-01T10:00']]);
  });
});

describe('repeating', () => {
  it.each([
    ['Trag jeden Montag um 18 Uhr Training ein', 'Training', '2027-01-04T18:00', { every: 'week', step: 1 }],
    ['Trag jeden Tag um 7 Uhr Tabletten ein', 'Tabletten', '2026-12-31T07:00', { every: 'day', step: 1 }],
    ['Trag jeden Tag Vokabeln ein', 'Vokabeln', '2026-12-30', { every: 'day', step: 1 }],
    ['Trag alle zwei Wochen dienstags um 17 Uhr Chor ein', 'Chor', '2027-01-05T17:00', { every: 'week', step: 2 }],
    ['Trag jeden Monat am 1. Taschengeld ein', 'Taschengeld', '2027-01-01', { every: 'month', step: 1 }],
    ['Trag jedes Jahr am 3. Mai Omas Geburtstag ein', 'Omas Geburtstag', '2027-05-03', { every: 'year', step: 1 }],
    ['Trag jeden Montag um 18 Uhr bis Ende Juni Training ein', 'Training', '2027-01-04T18:00', { every: 'week', step: 1, until: '2027-06-30' }],
    ['Trag bis zum 30. Juni jeden Freitag um 16 Uhr Nachhilfe ein', 'Nachhilfe', '2027-01-01T16:00', { every: 'week', step: 1, until: '2027-06-30' }],
    ['Trag jeden zweiten Donnerstagabend Kino ein', 'Kino', '2026-12-31T19:00', { every: 'week', step: 2 }],
  ])('%s', async (said, title, start, repeat) => {
    await say(said);
    expect(agenda.read()).toMatchObject([{ title, start, repeat }]);
  });
  it('says how often', async () => {
    expect((await say('Trag jeden Montag um 18 Uhr Training ein'))!.said).toBe('Eingetragen: Training, jeden Montag um 18 Uhr, zum ersten Mal am Montag, 4. Januar 2027.');
  });
  it('does not guess at several weekdays', async () => {
    expect((await say('Trag montags und mittwochs um 18 Uhr Training ein'))!.said).toContain('einzeln');
    expect(agenda.read()).toEqual([]);
  });

  const days = (e: Partial<Entry> & { start: string }, from: string, to: string) =>
    occurrences({ id: 'x', title: 'x', ...e }, new Date(`${from}T00:00`), new Date(`${to}T00:00`)).map((o) => o.day);
  it('leaves out short months and years without a 29.2., and does not move them', () => {
    expect(days({ start: '2027-01-31', repeat: { every: 'month', step: 1 } }, '2027-01-01', '2027-06-01')).toEqual(['2027-01-31', '2027-03-31', '2027-05-31']);
    expect(days({ start: '2028-02-29', repeat: { every: 'year', step: 1 } }, '2028-01-01', '2036-12-31')).toEqual(['2028-02-29', '2032-02-29', '2036-02-29']);
  });
  it('keeps the time of day over the clock change', () => {
    for (const [start, to] of [['2027-03-22T18:00', '2027-04-06'], ['2027-10-25T18:00', '2027-11-09']]) {
      const got = occurrences({ id: 'x', title: 'x', start, repeat: { every: 'week', step: 1 } }, new Date(start), new Date(`${to}T00:00`));
      expect(got.map((o) => [o.start.getHours(), o.end.getHours()])).toEqual([[18, 19], [18, 19], [18, 19]]);
    }
    expect(days({ start: '2027-03-27', repeat: { every: 'day', step: 1 } }, '2027-03-27', '2027-03-30')).toEqual(['2027-03-27', '2027-03-28', '2027-03-29']);
  });
  it('honours until, steps, days left out, and starts far from the beginning', () => {
    expect(days({ start: '2027-01-04', repeat: { every: 'week', step: 2, until: '2027-02-01' } }, '2027-01-01', '2028-01-01')).toEqual(['2027-01-04', '2027-01-18', '2027-02-01']);
    expect(days({ start: '2027-01-04', repeat: { every: 'day', step: 2 }, skip: ['2027-01-06'] }, '2027-01-01', '2027-01-11')).toEqual(['2027-01-04', '2027-01-08', '2027-01-10']);
    expect(days({ start: '2000-01-01', repeat: { every: 'day', step: 1 } }, '2040-05-01', '2040-05-03')).toEqual(['2040-05-01', '2040-05-02']);
    expect(days({ start: '2000-01-15', repeat: { every: 'month', step: 3 } }, '2040-01-01', '2040-12-31')).toEqual(['2040-01-15', '2040-04-15', '2040-07-15', '2040-10-15']);
    expect(days({ start: '2027-01-01', end: '2027-01-03' }, '2027-01-03', '2027-01-04')).toEqual(['2027-01-01']);
  });
});

describe('moving, renaming, deleting', () => {
  const training = { title: 'Training', start: '2026-12-30T18:00', end: '2026-12-30T19:30', repeat: { every: 'week' as const, step: 1 } };
  it('moves an appointment and keeps how long it takes', async () => {
    keep({ title: 'Zahnarzt', start: '2027-01-04T15:00', end: '2027-01-04T15:45' });
    const a = await say('Verschieb den Zahnarzt auf Freitag um 10');
    expect(a!.said).toBe('Verschoben: Zahnarzt, übermorgen um 10 Uhr bis 10 Uhr 45.');
    expect(spans()).toEqual([['Zahnarzt', '2027-01-01T10:00', '2027-01-01T10:45']]);
    await reply(a, 'rückgängig');
    expect(spans()).toEqual([['Zahnarzt', '2027-01-04T15:00', '2027-01-04T15:45']]);
  });
  it('moves only today when a day is named', async () => {
    keep(training);
    await say('Verschieb Training heute auf 19 Uhr');
    expect(agenda.read()).toMatchObject([{ start: '2026-12-30T18:00', skip: ['2026-12-30'] }, { title: 'Training', start: '2026-12-30T19:00', end: '2026-12-30T20:30' }]);
    expect(agenda.read()[1].repeat).toBeUndefined();
  });
  it('asks "nur diesmal oder immer?" for a series', async () => {
    keep(training);
    const ask = await say('Verschieb das Training auf 17 Uhr');
    expect(ask!.said).toContain('Nur diesmal oder immer?');
    expect(agenda.read()).toHaveLength(1);
    await reply(ask, 'immer');
    expect(agenda.read()).toMatchObject([{ start: '2026-12-30T17:00', repeat: { every: 'week' } }]);
    await reply(await say('Verschieb das Training auf 16 Uhr'), 'nur diesmal');
    expect(agenda.read()).toMatchObject([{ start: '2026-12-30T17:00', skip: ['2026-12-30'] }, { start: '2026-12-30T16:00' }]);
  });
  it('shifts the whole series to another weekday', async () => {
    keep(training);
    await reply(await say('Verschieb das Training auf Donnerstag'), 'immer');
    expect(agenda.read()).toMatchObject([{ start: '2026-12-31T18:00', end: '2026-12-31T19:30' }]);
  });
  it('asks where to, when not said', async () => {
    keep({ title: 'Zahnarzt', start: '2027-01-04T15:00' });
    const a = await say('Verschieb den Zahnarzt-Termin');
    await reply(a, 'auf Dienstag');
    expect(entries()).toMatchObject([['Zahnarzt', '2027-01-05T15:00']]);
  });
  it.each(['Nenn den Termin Zahnarzt in Kieferorthopäde um', 'Benenn den Zahnarzt-Termin um in Kieferorthopäde'])('%s', async (said) => {
    keep({ title: 'Zahnarzt', start: '2027-01-04T15:00' });
    await say(said);
    expect(agenda.read()[0].title).toBe('Kieferorthopäde');
  });
  it('asks for the new name', async () => {
    keep({ title: 'Zahnarzt', start: '2026-12-31T15:00' });
    await reply(await say('Nenn den Termin morgen um'), 'Kontrolle');
    expect(agenda.read()[0].title).toBe('Kontrolle');
  });
  it('always asks before it deletes', async () => {
    keep({ title: 'Zahnarzt', start: '2026-12-31T15:00' });
    const a = await say('Lösch den Zahnarzt-Termin');
    expect(a!.said).toBe('Soll ich Zahnarzt, morgen um 15 Uhr, wirklich löschen?');
    expect((await reply(a, 'nein'))!.said).toBe('Okay, ich lösche nichts.');
    expect(await reply(a, 'Wie ist das Wetter?')).toBeNull();
    expect(agenda.read()).toHaveLength(1);
    await reply(a, 'ja');
    expect(agenda.read()).toEqual([]);
  });
  it('deletes one time or all of a series', async () => {
    keep(training);
    const a = await say('Lösch das Training');
    expect(a!.said).toBe('Training wiederholt sich. Soll ich nur diesmal löschen, heute, oder alle?');
    await reply(a, 'nur diesmal');
    expect(agenda.read()).toMatchObject([{ skip: ['2026-12-30'] }]);
    await reply(await say('Sag das Training ab'), 'alle');
    expect(agenda.read()).toEqual([]);
  });
  it('asks which one when several fit', async () => {
    keep({ title: 'Zahnarzt', start: '2026-12-31T15:00' }, { title: 'Friseur', start: '2026-12-31T17:00' });
    const a = await say('Lösch den Termin morgen');
    expect(a!.said).toBe('Welchen meinst du: Zahnarzt, morgen um 15 Uhr. Oder Friseur, morgen um 17 Uhr?');
    for (const which of ['den Friseur', 'den zweiten', 'den um 17 Uhr']) expect((await reply(a, which))!.said, which).toContain('Soll ich Friseur');
    expect(agenda.read()).toHaveLength(2);
    expect((await say('Lösch alle Termine'))!.said).toContain('welchen');
  });
  it('can not touch what is only in the Android calendar', async () => {
    list = [ev('Zahnarzt', '2026-12-31T15:00', '2026-12-31T16:00')];
    for (const s of ['Lösch den Zahnarzt-Termin', 'Verschieb den Zahnarzt auf Freitag um 10']) expect((await say(s))!.said, s).toContain('nur in der Kalender-App');
    list = [];
    expect((await say('Lösch den Zahnarzt-Termin'))!.said).toContain('keinen passenden Termin');
    expect(await say('Verschieb den Zahnarzt auf Freitag um 10')).toBeNull();
  });
});

it('„Vergiss es“ right after it was written down takes it out again', async () => {
  const { extraCommand } = await import('./index');
  const ctx = { show: () => {}, signal: new AbortController().signal } as unknown as Ctx;
  await extraCommand('Trag morgen um 15 Uhr Zahnarzt ein', ctx);
  expect(agenda.read().some((e) => e.title === 'Zahnarzt')).toBe(true);
  expect((await extraCommand('Vergiss es', ctx))?.said).toContain('rückgängig');
  expect(agenda.read().some((e) => e.title === 'Zahnarzt')).toBe(false);
});
