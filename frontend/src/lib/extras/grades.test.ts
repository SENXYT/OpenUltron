import { beforeEach, describe, expect, it, vi } from 'vitest';
import { abitur, addGrade, asGrade, asPoints, average, gradeShelf, setCourse, standings } from '../school/grades';
import { grades, readGrade } from './grades';
import type { Ctx } from './types';

const kept = new Map<string, string>();
const shown: string[] = [];
const ctx = { show: (p: string) => void shown.push(p) } as unknown as Ctx;
const ask = async (said: string) => (grades.hears(said) ? grades.answer(said, ctx) : null);
beforeEach(() => {
  kept.clear();
  shown.length = 0;
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
});
const g = (subject: string, points: number, kind: 'written' | 'oral' | 'other' = 'written') => addGrade({ subject, points, kind, day: '2027-01-08' });

describe('points and grades', () => {
  it('there and back', () => {
    expect([15, 14, 13, 12, 11, 10, 7, 5, 4, 3, 2, 1, 0].map(asGrade)).toEqual(['1+', '1', '1-', '2+', '2', '2-', '3-', '4', '4-', '5+', '5', '5-', '6']);
    for (let p = 1; p <= 15; p++) expect(asPoints(Number(asGrade(p)[0]), asGrade(p)[1] ?? '')).toBe(p);
    expect(asPoints(6, '+')).toBe(0);
  });
  it('exams count half, or what you set', () => {
    g('Mathe', 12); g('Mathematik', 10); g('M', 5, 'oral'); g('Deutsch', 9, 'other');
    expect(standings().map((s) => [s.subject, s.points])).toEqual([['Deutsch', 9], ['Mathe', 8]]);
    setCourse('Mathe', { written: 100 });
    expect(standings()[1].points).toBe(11);
    expect(average()).toMatchObject({ points: 10 });
  });
  it('the Abitur, estimated', () => {
    expect(abitur()).toBeNull();
    g('Mathe', 15);
    expect(abitur()).toEqual({ points: 900, grade: 1 });
    g('Deutsch', 9);
    expect(abitur()).toEqual({ points: 720, grade: 1.6 });
    setCourse('Mathe', { advanced: true });
    expect(abitur()).toEqual({ points: 780, grade: 1.3 });
    kept.clear();
    g('Mathe', 4);
    expect(abitur()).toEqual({ points: 240, grade: null });
    kept.clear();
    g('Mathe', 5);
    expect(abitur()).toEqual({ points: 300, grade: 4 });
  });
});

describe('by voice', () => {
  it.each([
    ['Ich habe eine 2 plus in Mathe', 'Mathe', 12, undefined],
    ['Ultron, ich hab 11 Punkte in der Deutsch-Klausur', 'Deutsch', 11, 'written'],
    ['Ich habe in Englisch mündlich 13 Punkte', 'Englisch', 13, 'oral'],
    ['In Bio habe ich eine drei minus', 'Bio', 7, undefined],
    ['Trag in Chemie eine 1- ein', 'Chemie', 13, undefined],
    ['Ich habe heute eine Eins in der Mathearbeit bekommen', 'Mathe', 14, 'written'],
    ['Neue Note: Geschichte 8 Punkte Referat', 'Geschichte', 8, 'other'],
    ['Ich habe null Punkte in Physik', 'Physik', 0, undefined],
  ])('%s', (said, subject, points, kind) => expect(readGrade(said)).toEqual({ subject, points, kind }));
  it.each(['Ich habe 5 Punkte in dem Spiel', 'Ich habe in Mathe Seite 42 auf', 'Ich habe morgen 2 Stunden Mathe', 'Ich habe um 3 Uhr Deutsch', 'Was sind 5 Punkte in Mathe wert?', 'Ich habe 20 Punkte in Mathe', 'Ich habe Mathe am 3.4. geschrieben', 'Ich habe in Mathe 3 Aufgaben auf', 'Wie ist mein Akku?', 'Wie ist die Note für ein Lied?'])('not: %s', (said) => expect(grades.hears(said)).toBe(false));

  it('writes it down, and takes a correction', async () => {
    const a = (await ask('Ich habe eine 2 plus in Mathe'))!;
    expect(a).toMatchObject({ own: true, soft: true });
    expect(a.said).toBe('Eingetragen: Mathe, 12 Punkte, also 2 plus, als Klausur. War es keine Klausur, sag „mündlich“ oder „Test“.');
    expect((await a.next!('mündlich', ctx))!.said).toBe('Okay, zählt als Mündlich.');
    expect(gradeShelf.read()).toMatchObject([{ subject: 'Mathe', points: 12, kind: 'oral' }]);
    expect(await a.next!('Wie wird das Wetter?', ctx)).toBeNull();
    expect((await a.next!('Lösch das wieder', ctx))!.said).toContain('weg');
    expect(gradeShelf.read()).toEqual([]);
  });
  it('says the averages', async () => {
    expect((await ask('Wie ist mein Schnitt?'))!.said).toContain('noch keine Noten');
    g('Mathe', 12); g('Mathe', 10); g('Deutsch', 8);
    expect((await ask('Wie ist mein Notenschnitt'))!.said).toBe('Dein Schnitt ist 2,5, das sind 9,5 Punkte in 2 Fächern.');
    for (const q of ['Wie ist mein Schnitt in Mathe?', 'Wie stehe ich in Mathe', 'Was ist meine Mathenote?']) expect((await ask(q))!.said).toBe('In Mathe stehst du bei 11,0 Punkten, das ist eine 2. Das sind 2 Noten.');
    expect((await ask('Wie wäre mein Abischnitt?'))!.said).toContain('Abi etwa 2,5');
    await ask('Zeig mir meine Noten');
    expect(shown).toEqual(['grades']);
  });
});

it('a number in a sentence about a subject is not always a grade', () => {
  for (const s of ['Ich habe am 3. Januar eine Mathe-Klausur', 'Ich habe morgen um 3 eine Mathe Nachhilfe', 'Ich habe noch zwei Hefte für Mathe', 'Ich habe Mathe in Raum 5', 'Heute habe ich 6 Kapitel in Biologie gelesen',
    'Es gab in Sport drei Tore', 'Notiere 3 Ideen für das Deutsch Referat', 'Ich habe beim Basketball in Sport 12 Punkte geworfen', 'Ich habe in Mathe Nummer 3 gemacht', 'Trag am 3. eine Mathe Klausur ein'])
    expect(readGrade(s), s).toBeNull();
  for (const [s, points] of [['Ich habe am 3. Januar eine 2 in Mathe geschrieben', 11], ['Trag eine 2 in Mathe ein', 11], ['Trag 11 Punkte in Deutsch ein', 11], ['Ich habe in Mathe eine 2 plus', 12], ['Ich habe in der Mathe-Klausur eine 3 zurückbekommen', 8], ['Ich habe in Mathe eine Drei bekommen', 8]] as const)
    expect(readGrade(s)?.points, s).toBe(points);
});
