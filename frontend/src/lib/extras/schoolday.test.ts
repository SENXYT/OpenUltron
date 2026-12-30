/** Lernplan, bag and the look back at the week, against one made-up school. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../phone', async (real) => ({ ...(await real<object>()), onNativePhone: () => false }));
import { addGrade } from '../school/grades';
import { saveSchool, type Lesson, type School } from '../school/school';
import { agenda } from './agenda';
import { bag, openFor, sayBag, thingsFor } from './bag';
import { studyShelf } from './focus';
import { offer, planned, savePlan, slot, study, studyPlan, tests, type Test } from './study';
import { addTasks, readTasks, saveTasks } from './tasks';
import type { Ctx } from './types';
import { sayWeek, week } from './week';

const kept = new Map<string, string>();
const ctx = {} as Ctx;
const NOW = new Date(2027, 0, 6, 16); // a Wednesday
const lesson = (date: string, from: string, to: string, name: string, more: Partial<Lesson> = {}): Lesson => ({ date, from, to, subject: name.slice(0, 2), name, room: 'R1', kind: 'normal', info: '', ...more });
const put = (s: Partial<School>) => saveSchool({ at: NOW.getTime(), lessons: [], exams: [], homework: [], notes: [], ...s });
const exam = (id: string, subject: string, date: string) => ({ id, subject, date, from: '09:00', name: '', text: '' });
beforeEach(() => {
  kept.clear();
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
});
afterEach(() => void vi.useRealTimers());
const at = (d: Date) => d.toLocaleString('sv').slice(5, 16);

describe('Lernplan', () => {
  const t: Test = { id: 'u1', subject: 'Mathe', day: '2027-01-15' };
  it('knows the exams of the school and of the calendar, each once', () => {
    put({ exams: [exam('1', 'Mathe', '2027-01-15'), exam('0', 'Deutsch', '2027-01-04')] });
    agenda.save([{ id: 'a', title: 'Matheklausur', start: '2027-01-15T09:00' }, { id: 'b', title: 'Klausur Englisch', start: '2027-01-20' }, { id: 'c', title: 'Klausurtagung', start: '2027-01-20' }, { id: 'd', title: 'Arbeit', start: '2027-01-20' }]);
    expect(tests(NOW)).toEqual([{ id: 'u1', subject: 'Mathe', day: '2027-01-15' }, { id: 'eb', subject: 'Englisch', day: '2027-01-20' }]);
  });
  it('finds room after school and around your appointments', async () => {
    put({ lessons: [lesson('2027-01-07', '07:55', '15:20', 'Mathe'), lesson('2027-01-08', '07:55', '12:00', 'Mathe')] });
    agenda.save([{ id: 'x', title: 'Training', start: '2027-01-08T15:15', end: '2027-01-08T17:05' }, { id: 'y', title: 'Alles', start: '2027-01-11T10:00', end: '2027-01-11T22:00' }]);
    expect(at((await slot(new Date(2027, 0, 7), NOW))!)).toBe('01-07 16:30');
    expect(at((await slot(new Date(2027, 0, 8), NOW))!)).toBe('01-08 17:15');
    expect(at((await slot(new Date(2027, 0, 9), NOW))!)).toBe('01-09 11:00');
    expect(await slot(new Date(2027, 0, 11), NOW)).toBeNull();
    expect(at((await slot(new Date(2027, 0, 6), NOW))!)).toBe('01-06 16:30');
  });
  it('spreads the topics, the last day is for all of them', async () => {
    const two = await studyPlan(t, ['Vektoren', 'Ableitungen'], NOW);
    expect(two.map((s) => `${at(s.start)} ${s.what}`)).toEqual(['01-11 15:00 Vektoren', '01-13 15:00 Ableitungen', '01-14 15:00 alles wiederholen']);
    const many = await studyPlan(t, ['a', 'b', 'c', 'd', 'e', 'f', 'g'], NOW);
    expect(many).toHaveLength(5);
    expect(many.slice(0, 4).flatMap((s) => s.what.split(', '))).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    expect((await studyPlan({ ...t, day: '2027-01-07' }, ['x'], NOW)).map((s) => at(s.start))).toEqual(['01-06 16:30']);
  });
  it('replaces its own plan and leaves the rest', async () => {
    agenda.save([{ id: 'mine', title: 'Kino', start: '2027-01-08T19:00' }]);
    savePlan(t, await studyPlan(t, [], NOW));
    savePlan(t, await studyPlan(t, ['Vektoren', 'Ableitungen'], NOW));
    expect(planned(t)).toHaveLength(3);
    expect(planned(t)[0]).toMatchObject({ title: 'Mathe lernen: Vektoren', start: '2027-01-11T15:00', end: '2027-01-11T15:45', warn: [0], subject: 'Mathe' });
    expect(agenda.read()).toHaveLength(4);
    expect(tests(NOW)).toEqual([]);
  });
  it('by voice: topics, then yes', async () => {
    put({ exams: [exam('1', 'Mathe', '2027-01-15')] });
    expect(offer(NOW)?.id).toBe('u1');
    const a = (await study.answer('Mach mir einen Lernplan für Mathe', ctx))!;
    expect(a.said).toContain('Was kommt in Mathe dran?');
    const b = (await a.next!('Vektoren und Ableitungen', ctx))!;
    expect(b.said).toContain('Freitag, 15. Januar');
    expect(b.said).toContain('Vektoren');
    expect(planned(t)).toEqual([]);
    expect((await b.next!('ja', ctx))!.said).toContain('Steht im Kalender');
    expect(planned(t)).toHaveLength(3);
    expect(offer(NOW)).toBeNull();
  });
  it('an exam it does not know yet', async () => {
    const a = (await study.answer('Lernplan für Bio am 20. Januar', ctx))!;
    expect(a.said).toContain('Was kommt in Bio dran?');
    expect((await a.next!('weiter', ctx))!.said).toContain('Mittwoch, 20. Januar');
    const b = (await study.answer('Lernplan', ctx))!;
    expect(b.said).toContain('noch keine Klausur');
    expect((await b.next!('Ich schreibe Physik am 22. Januar', ctx))!.said).toContain('Physik');
  });
  it.each(['Lernplan', 'Erstelle bitte einen Lernplan für die Mathe-Klausur', 'Verteile mir das Lernen für Deutsch'])('hears: %s', (s) => expect(study.hears(s)).toBe(true));
  it.each(['Lernplan erklären was das ist', 'Wie macht man einen Lernplan?', 'Ich lerne jetzt Mathe'])('not: %s', (s) => expect(study.hears(s)).toBe(false));
});

describe('the bag', () => {
  beforeEach(() => void put({
    lessons: [lesson('2027-01-07', '07:55', '08:40', 'Mathe'), lesson('2027-01-07', '08:45', '09:30', 'Mathe'), lesson('2027-01-07', '09:50', '10:35', 'Sport'), lesson('2027-01-07', '11:00', '11:45', 'Kunst', { kind: 'cancelled' })],
    homework: [{ id: 'h1', subject: 'Ma', due: '2027-01-07', given: '', text: 'S. 42', done: false }, { id: 'h2', subject: 'Sp', due: '2027-01-07', given: '', text: 'x', done: true }],
  }));
  it('subjects, things and what is not done', async () => {
    addTasks([{ text: 'Unterschrift', due: '2027-01-07' }]);
    const said = 'Pack für morgen ein: Mathe und Sport. Denk an Sportsachen. Los geht es um 7 Uhr 55 in R1. Noch nicht gemacht: Unterschrift. Mathe: S. 42.';
    for (const q of ['Was muss ich für morgen einpacken?', 'Was muss ich einpacken', 'Was brauche ich morgen für die Schule mitnehmen', 'Tasche packen', 'Was muss ich morgen mitnehmen?']) {
      expect(bag.hears(q), q).toBe(true);
      expect((await bag.answer(q, ctx))!.said).toBe(said);
    }
  });
  it('homework that is on the list too is named once', () => {
    saveTasks([{ id: '1', text: 'S. 42', at: 1, due: '2027-01-07', subject: 'Mathe', untis: 'h1' }]);
    expect(openFor(new Date(2027, 0, 7))).toEqual(['Mathe: S. 42']);
    saveTasks(readTasks().map((t) => ({ ...t, done: 2 })));
    expect(openFor(new Date(2027, 0, 7))).toEqual([]);
  });
  it('remembers what a subject always needs', async () => {
    expect((await bag.answer('Für Mathe brauche ich immer den Taschenrechner und mein Geodreieck', ctx))!.said).toBe('Okay. Für Mathe erinnere ich dich immer an Taschenrechner und Geodreieck.');
    expect(sayBag(new Date(2027, 0, 7), NOW)).toContain('Denk an Taschenrechner, Geodreieck und Sportsachen.');
    await bag.answer('Für Sport brauche ich nichts', ctx);
    expect(thingsFor('Sport')).toEqual([]);
  });
  it.each(['Für die Reise brauche ich immer einen Pass', 'Was kommt heute im Fernsehen?', 'Was muss ich heute machen?', 'Was brauche ich für Pfannkuchen?', 'Was muss ich beachten?'])('not: %s', (s) => expect(bag.hears(s)).toBe(false));
});

describe('the week', () => {
  it('what was and what comes', async () => {
    put({ lessons: [lesson('2027-01-05', '08:00', '08:45', 'Mathe', { kind: 'cancelled' })], exams: [exam('1', 'Mathe', '2027-01-15')] });
    addTasks(['Müll', { text: 'S. 42', due: '2027-01-11', subject: 'Deutsch' }]);
    saveTasks(readTasks().map((t) => (t.text === 'Müll' ? { ...t, done: new Date(2027, 0, 5).getTime() } : t)));
    studyShelf.save([{ id: 'a', day: '2027-01-05', minutes: 61 }, { id: 'b', day: '2027-01-06', minutes: 24 }, { id: 'c', day: '2026-12-28', minutes: 500 }]);
    addGrade({ subject: 'Bio', points: 12, kind: 'oral', day: '2027-01-05' });
    agenda.save([{ id: 'x', title: 'Zahnarzt', start: '2027-01-12T15:00' }, { id: 'lern:u1:0', title: 'Mathe lernen', start: '2027-01-13T15:00' }]);
    expect(await sayWeek(new Date(2027, 0, 10, 18))).toBe('Deine Woche. Du hast eine Aufgabe erledigt. Gelernt hast du eine Stunde und 25 Minuten. Neue Noten: Bio 2 plus. Eine Stunde ist ausgefallen. Was kommt: Du schreibst Mathe am Freitag. Ein Termin: Zahnarzt am Dienstag um 15 Uhr. Fällig ist: Deutsch, S. 42.');
  });
  it('an empty one', async () => expect(await sayWeek(NOW)).toBe('In dieser Woche habe ich nichts, was du abgehakt oder gelernt hast. Für die nächsten Tage steht nichts an.'));
  it.each(['Wochenrückblick', 'Mach mir einen Wochenrückblick', 'Wie war meine Woche?'])('hears: %s', (s) => expect(week.hears(s)).toBe(true));
});

it('what you need once is nothing for the bag', () => {
  for (const s of ['Ich brauche für Deutsch noch Hilfe', 'Für Mathe brauche ich noch zehn Minuten', 'Ich brauche für Sport auch neue Schuhe']) expect(bag.hears(s), s).toBe(false);
  for (const s of ['Für Sport brauche ich immer Turnschuhe', 'Ich brauche für Mathe auch immer den Taschenrechner']) expect(bag.hears(s), s).toBe(true);
});
