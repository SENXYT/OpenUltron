import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: async () => ({}) }));
import { saveSchool, type Lesson } from '../school/school';
import { setWork, workOf } from '../school/homework';
import { canon, nextDay, subjectNames, subjectNow } from '../school/subjects';
import { dropExtra, extraCommand } from '.';
import { cutDue, hearWish, homework, parseHomework } from './homework';
import { readTasks } from './tasks';
import type { Ctx } from './types';

const NOW = new Date(2027, 0, 6, 10, 20); // a Wednesday
const show = vi.fn();
const ai = vi.fn(async () => '');
const ctx: Ctx = { own: false, signal: new AbortController().signal, ai, gemma: async () => false, show };
const say = (s: string) => extraCommand(s, ctx);
const lesson = (day: string, from: string, to: string, subject: string, name: string, kind: Lesson['kind'] = 'normal'): Lesson => ({ date: `2027-01-${day}`, from, to, subject, name, room: '', kind, info: '' });
const plan = () => saveSchool({ at: 1, exams: [], homework: [], notes: [], lessons: [
  lesson('06', '07:35', '08:20', 'M', 'Mathematik'), lesson('06', '08:25', '09:10', 'M', 'Mathematik'), lesson('06', '09:30', '10:15', 'D', 'Deutsch'), lesson('06', '11:25', '12:10', 'BI', 'Biologie'),
  lesson('07', '07:35', '08:20', 'M', 'Mathematik', 'cancelled'), lesson('08', '07:35', '08:20', 'M', 'Mathematik'), lesson('08', '09:30', '10:15', 'D', 'Deutsch', 'substitute'),
  lesson('07', '09:30', '10:15', 'Eth', 'Ethik', 'cancelled'),
] });
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  dropExtra();
  hearWish(null);
  show.mockClear();
  ai.mockClear();
  plan();
});

describe('subjects', () => {
  it('knows them by code, by name and as people say them', () => {
    expect(['M', 'mathe', 'Mathematik', 'Mathe LK', 'bio', 'Kunst', 'kunst'].map(canon)).toEqual(['Mathematik', 'Mathematik', 'Mathematik', 'Mathematik', 'Biologie', 'Kunst', 'Kunst']);
    expect(subjectNames()).toEqual(['Biologie', 'Deutsch', 'Ethik', 'Mathematik']);
  });
  it('knows what is on, and what was just over', () => {
    const at = (h: number, m: number, day = 6) => subjectNow(new Date(2027, 0, day, h, m));
    expect(at(9, 40)).toBe('Deutsch');
    expect(at(10, 30)).toBe('Deutsch');
    expect(at(10, 31)).toBe('');
    expect(at(8, 24)).toBe('Mathematik');
    expect(at(7, 0)).toBe('');
    expect(at(7, 40, 7)).toBe(''); // cancelled
  });
  it('finds the next lesson that takes place', () => {
    expect(nextDay('Mathe', NOW)).toBe('2027-01-08'); // the one tomorrow is cancelled
    expect(nextDay('Mathe', new Date(2027, 0, 6, 7, 0))).toBe('2027-01-06');
    expect(nextDay('Mathe', new Date(2027, 0, 6, 7, 40))).toBe('2027-01-08'); // the second half of a double lesson is not the next time
    expect(nextDay('Bio', NOW)).toBe('2027-01-06');
    expect(nextDay('Ethik', NOW)).toBe('');
    expect(nextDay('Kunst', NOW)).toBe('');
  });
});

it('finds the day wherever it stands, and leaves pages alone', () => {
  expect(cutDue('S. 42 Nr. 3 bis morgen', NOW)).toEqual({ rest: 'S. 42 Nr. 3', due: '2027-01-07' });
  expect(cutDue('bis Freitag um 8 Uhr S. 42 Nr. 3', NOW)).toEqual({ rest: 'S. 42 Nr. 3', due: '2027-01-08T08:00' });
  expect(cutDue('Gedicht zum nächsten Montag', NOW).due).toBe('2027-01-11');
  expect(cutDue('Vokabeln bis zur nächsten Stunde', NOW)).toEqual({ rest: 'Vokabeln', next: true });
  for (const s of ['lies bis Seite 42', 'S. 3 bis 5', 'Material für das Referat', 'etwas zum Lesen']) expect(cutDue(s, NOW), s).toEqual({ rest: s });
});

describe('what is homework', () => {
  it.each<[string, object]>([
    ['Ich habe in Mathe S. 42 Nr. 3 auf, bis morgen', { do: 'add', subject: 'Mathematik', text: 'S. 42 Nr. 3', due: '2027-01-07' }],
    ['Ultron, ich hab in Mathe bis Freitag S. 42 Nr. 3 auf.', { do: 'add', subject: 'Mathematik', text: 'S. 42 Nr. 3', due: '2027-01-08' }],
    ['Ich habe bis Freitag in Deutsch das Gedicht auf', { do: 'add', subject: 'Deutsch', text: 'das Gedicht', due: '2027-01-08' }],
    ['Wir haben in Bio das Arbeitsblatt aufbekommen', { do: 'add', subject: 'Biologie', text: 'das Arbeitsblatt' }],
    ['In Deutsch habe ich das Gedicht auf zu Freitag', { do: 'add', subject: 'Deutsch', text: 'das Gedicht', due: '2027-01-08' }],
    ['Ich hab diese Hausaufgabe in Mathe: S. 42 Nr. 3 bis morgen', { do: 'add', subject: 'Mathematik', text: 'S. 42 Nr. 3', due: '2027-01-07' }],
    ['Ich hab diese Hausaufgabe bis Freitag: Mathe S. 42 Nr. 3', { do: 'add', subject: 'Mathematik', text: 'S. 42 Nr. 3', due: '2027-01-08' }],
    ['Ich habe eine Mathe-Hausaufgabe auf: S. 42', { do: 'add', subject: 'Mathematik', text: 'S. 42' }],
    ['Ich habe diese Hausaufgabe: Referat vorbereiten', { do: 'add', text: 'Referat vorbereiten' }],
    ['Hausaufgabe Deutsch: Gedicht analysieren bis Freitag', { do: 'add', subject: 'Deutsch', text: 'Gedicht analysieren', due: '2027-01-08' }],
    ['Hausaufgabe Deutsch Gedicht analysieren', { do: 'add', subject: 'Deutsch', text: 'Gedicht analysieren' }],
    ['Neue Hausaufgabe in Mathe: S. 42 Nr. 3 bis zur nächsten Stunde', { do: 'add', subject: 'Mathematik', text: 'S. 42 Nr. 3', next: true }],
    ['Mathe-Hausaufgabe: S. 12', { do: 'add', subject: 'Mathematik', text: 'S. 12' }],
    ['Schreib S. 42 als Hausaufgabe in Mathe auf', { do: 'add', subject: 'Mathematik', text: 'S. 42' }],
    ['Trag S. 42 als Hausaufgabe ein für Mathe', { do: 'add', subject: 'Mathematik', text: 'S. 42' }],
    ['Ich habe in Mathe Hausaufgaben auf', { do: 'add', subject: 'Mathematik', text: '' }],
    ['Mach meine Mathe-Hausaufgabe', { do: 'solve', subject: 'Mathematik' }],
    ['Löse meine Mathehausaufgaben', { do: 'solve', subject: 'Mathematik' }],
    ['Kannst du meine Hausaufgaben in Deutsch machen?', { do: 'solve', subject: 'Deutsch' }],
    ['Hilf mir bei der Hausaufgabe', { do: 'solve', subject: '' }],
    ['Löse die Hausaufgabe', { do: 'solve', subject: '' }],
    ['Zeig meine Hausaufgaben', { do: 'show', subject: '' }],
    ['Zeig mir meine Mathe-Hausaufgaben an', { do: 'show', subject: 'Mathematik' }],
    ['Öffne die Hausaufgaben', { do: 'show', subject: '' }],
    ['Tafelfoto', { do: 'board' }],
    ['Mach ein Tafelfoto', { do: 'board' }],
    ['Fotografier die Tafel', { do: 'board' }],
    ['Mach mal ein Foto von der Tafel', { do: 'board' }],
    ['Schreib die Tafel ab', { do: 'board' }],
  ])('takes: %s', (s, want) => expect(parseHomework(s, NOW)).toEqual(want));

  it.each([
    'Welche Hausaufgaben habe ich auf?', 'Welche Hausaufgaben habe ich?', 'Was habe ich in Mathe auf?', 'Was habe ich auf', 'Habe ich Hausaufgaben auf?', 'Hab ich morgen Mathe?',
    'Ich habe in Mathe nichts auf', 'Ich habe in Mathe keine Hausaufgaben auf', 'Ich habe in der Küche das Licht auf', 'Ich habe in Deutschland ein Haus auf dem Land', 'Ich habe in Mathe eine Zwei', 'Ich habe das Fenster auf',
    'Erinnere mich an die Hausaufgaben, wenn ich YouTube öffne', 'Erinnere mich um 18 Uhr an die Hausaufgaben', 'Hausaufgaben sind doof', 'Setz Hausaufgaben auf die Liste', 'Setz Milch auf die Liste', 'Zeig meine Aufgaben',
    'Hak die Mathe-Hausaufgabe ab', 'Mathe Hausaufgabe erledigt', 'Mach ein Foto', 'Öffne die Kamera', 'Mach die Musik lauter', 'Lies meine Handschrift', 'Schreib in Notes: Hausaufgaben Mathe', 'Zeig meinen Stundenplan',
    'Lösche alle Hausaufgaben', 'Mach mir einen Plan für meine Hausaufgaben', 'Lies mir die Tafel Schokolade vor', 'Stell einen Timer auf 10 Minuten für die Hausaufgaben',
  ])('leaves alone: %s', (s) => expect(homework.hears(s)).toBe(false));
});

it('writes it down and says which pages it needs', async () => {
  const got = await say('Ich habe in Mathe S. 42 Nr. 3 auf, bis morgen');
  expect(got).toMatchObject({ own: true, said: 'Notiert: Mathematik, S. 42 Nr. 3, bis morgen. Zum Lösen brauche ich: Buch S. 42. Sag „Löse meine Mathematik-Hausaufgabe“, wenn du fotografieren willst.' });
  expect(ai).not.toHaveBeenCalled();
  expect(readTasks()).toMatchObject([{ text: 'S. 42 Nr. 3', subject: 'Mathematik', due: '2027-01-07' }]);
  expect(workOf(readTasks()[0].id).needs).toBe('Buch S. 42');
  expect((await say('Ich habe in Mathe S. 42 Nr. 3 auf, bis Freitag'))!.said).toContain('Das steht schon da');
  expect(readTasks()).toMatchObject([{ due: '2027-01-08' }]);
});
it('takes the next lesson when you name no day', async () => {
  expect((await say('Ich habe in Mathe S. 7 auf'))!.said).toContain('bis übermorgen, das ist die nächste Stunde');
  expect(readTasks()[0].due).toBe('2027-01-08');
});
it('asks for the day only when nobody knows it, and keeps the homework either way', async () => {
  const got = await say('Hausaufgabe Ethik: S. 5');
  expect(got!.said).toContain('Bis wann ist das?');
  expect(readTasks()).toMatchObject([{ subject: 'Ethik' }]);
  expect((await say('Montag'))!.said).toBe('Gut, bis Montag, 11. Januar.');
  expect(readTasks()[0].due).toBe('2027-01-11');
  await say('Hausaufgabe Ethik: S. 6');
  expect((await say('egal'))!.said).toBe('Okay, ohne Datum.');
  expect(readTasks()).toHaveLength(2);
});
it('takes the subject of the lesson, else it asks', async () => {
  expect((await say('Ich habe diese Hausaufgabe: S. 9 lesen'))!.said).toContain('Deutsch (das Fach von eben)');
  vi.setSystemTime(new Date(2027, 0, 6, 15, 0));
  expect((await say('Ich habe diese Hausaufgabe: S. 10 lesen bis Freitag'))!.said).toBe('Für welches Fach ist das?');
  expect((await say('In Bio'))!.said).toContain('Biologie, S. 10 lesen, bis übermorgen');
  expect((await say('Ich habe in Mathe Hausaufgaben auf'))!.said).toBe('Was hast du in Mathematik auf?');
  await say('S. 11 bis Montag');
  expect(readTasks().slice(-1)[0]).toMatchObject({ subject: 'Mathematik', text: 'S. 11', due: '2027-01-11' });
});
it('asks an AI only when the homework names no page', async () => {
  ai.mockResolvedValueOnce('das Gedicht');
  expect((await say('Hausaufgabe Deutsch: Gedicht analysieren'))!.said).toContain('Zum Lösen brauche ich: das Gedicht.');
  ai.mockResolvedValueOnce('NICHTS');
  expect((await say('Hausaufgabe Deutsch: Erörterung über Handys schreiben'))!.said).not.toContain('brauche ich');
});
it('opens it and says what is missing', async () => {
  expect((await say('Löse meine Mathe-Hausaufgabe'))!.said).toContain('Ich kenne keine offene Hausaufgabe in Mathematik');
  await say('Ich habe in Mathe S. 42 Nr. 3 auf bis Freitag');
  await say('Ich habe in Mathe S. 40 auf bis morgen');
  const [later, first] = readTasks();
  expect((await say('Löse meine Mathe-Hausaufgabe'))!.said).toBe('Mathematik: S. 40. Danach kommt noch eine. Ich brauche dafür: Buch S. 40. Mach ein Foto davon oder wähle ein Bild.');
  expect(show).toHaveBeenLastCalledWith('homework', first.id);
  setWork(first.id, { photos: [{ id: 'p', name: 'Seite', at: 1 }] });
  await say('Löse meine Mathe-Hausaufgabe');
  expect(show).toHaveBeenLastCalledWith('homework', `${first.id} solve`);
  setWork(first.id, { solution: 'x = 2' });
  expect((await say('Mach meine Hausaufgabe'))!.said).toContain('Die Lösung steht schon da.');
  expect((await say('Zeig meine Hausaufgaben'))!.said).toBe('Du hast 2 offene Hausaufgaben.');
  expect(later.due).toBe('2027-01-08');
});
it('hands your wish to the page, once and only when it waits', async () => {
  const take = vi.fn();
  hearWish(take);
  expect((await say('nur Nummer 3'))!.said).toBe('Okay, ich ändere die Lösung.');
  expect(take).toHaveBeenCalledWith('nur Nummer 3');
  expect(await say('kürzer')).toBeNull();
});

it('„Trag … ein“ goes where it belongs', async () => {
  expect(parseHomework('Trag die Hausaufgabe Mathe S. 4 ein', new Date(2027, 0, 6))).toMatchObject({ do: 'add', text: 'S. 4' });
  for (const s of ['Trag meine Mathe-Hausaufgabe S. 42 bis Freitag ein', 'Trag meine Mathe Hausaufgabe S. 42 bis Freitag ein'])
    expect(parseHomework(s, new Date(2027, 0, 6)), s).toMatchObject({ do: 'add', text: 'S. 42', due: '2027-01-08' });
  expect((await extraCommand('Trag eine 2 in Mathe ein', { signal: new AbortController().signal } as Ctx))?.said).toContain('11 Punkte');
});
