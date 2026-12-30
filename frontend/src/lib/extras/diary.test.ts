import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ rows: [] as any[], full: false, broken: false }));
vi.mock('./diaryStore', () => ({
  loadEntries: async () => {
    if (db.broken) throw new Error('broken');
    return [...db.rows].sort((a, b) => b.at - a.at);
  },
  putEntry: async (e: any) => {
    if (db.full) throw new Error('full');
    db.rows = [...db.rows.filter((x) => x.id !== e.id), e];
  },
  deleteEntry: async (id: string) => void (db.rows = db.rows.filter((x) => x.id !== id)),
}));
vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: vi.fn() }));

import { isPrivate } from '../private';
import { dayName, diary, NOT_SAVED, pastDay } from './diary';
import type { Answer, Ctx } from './types';

const shown: string[] = [];
let gemma = true, reply = 'Du hattest eine gute Woche.';
const asked: [string, unknown][] = [];
const ctx: Ctx = { own: false, signal: new AbortController().signal, ai: async (q, o) => (asked.push([q, o]), reply), gemma: async () => gemma, show: (p) => void shown.push(p) };
const say = (s: string) => diary.answer(s, ctx);
const then = (a: Answer | null, s: string) => a!.next!(s, ctx);
const texts = () => db.rows.map((e) => e.text);
const on = (y: number, m: number, d: number, h: number, text: string) => ({ id: text, at: new Date(y, m, d, h).getTime(), text });

beforeEach(() => {
  db.rows = [];
  [db.full, db.broken, gemma, reply] = [false, false, true, 'Du hattest eine gute Woche.'];
  shown.length = asked.length = 0;
  vi.useFakeTimers({ now: new Date(2026, 11, 30, 20, 0), toFake: ['Date'] }); // a Wednesday
});

describe('saving', () => {
  it.each([
    ['Tagebuch: heute war es schön.', 'Heute war es schön.'],
    ['Liebes Tagebuch, ich habe Tom getroffen', 'Ich habe Tom getroffen.'],
    ['liebes tagebuch heute war gut', 'Heute war gut.'],
    ['Hey Ultron, schreib in mein Tagebuch: Danke an Mama, danke', 'Danke an Mama, danke.'],
    ['Schreib ins Tagebuch, dass ich müde bin!', 'Dass ich müde bin!'],
    ['Tagebuch heute hat es geschneit', 'Heute hat es geschneit.'],
  ])('keeps "%s"', async (said, text) => {
    expect(diary.hears(said)).toBe(true);
    expect(await say(said)).toEqual({ said: 'Notiert.', own: true });
    expect(texts()).toEqual([text]);
    expect(asked).toEqual([]);
  });

  it.each([
    'Was ist ein Tagebuch?', 'Das Tagebuch der Anne Frank', 'Erzähl mir vom Tagebuch der Anne Frank', 'Lies das Tagebuch der Anne Frank vor',
    'Erinnere mich ans Tagebuch', 'Erinnere mich morgen ans Tagebuch schreiben', 'Schreib ein Gedicht über ein Tagebuch', 'Wie führe ich ein Tagebuch?',
    'Was steht im Tagebuch eines Kapitäns?', 'Wie kann ich mein Tagebuch löschen?', 'Schreib in Notes: Milch', 'Lösch den letzten Eintrag',
  ])('leaves "%s" to others', (said) => expect(diary.hears(said)).toBe(false));

  it('counts every sentence about your own diary as private', () => {
    for (const s of ['Tagebuch: heute war gut', 'Lies mein Tagebuch von gestern vor', 'Fasse meine Woche im Tagebuch zusammen']) expect(isPrivate(s)).toBe(true);
  });

  it('never says it is saved when it is not', async () => {
    db.full = true;
    expect((await say('Tagebuch: heute war gut'))!.said).toBe(NOT_SAVED);
    const a = await say('Neuer Tagebucheintrag');
    const b = await then(a, 'Heute war gut');
    expect(b).toEqual({ said: NOT_SAVED, own: true });
  });

  it('takes several sentences into one entry until you are done', async () => {
    const a = await say('Neuer Tagebucheintrag');
    expect(a!.said).toBe('Was möchtest du aufschreiben?');
    const b = await then(a, 'Heute war ich im Wald');
    expect(b!.said).toBe('Notiert. Noch etwas?');
    expect(texts()).toEqual(['Heute war ich im Wald.']);
    const c = await then(await then(b, 'ja'), 'Das war schön, danke.');
    expect((await then(c, 'Nein, danke'))!.said).toBe('Gut, es steht in deinem Tagebuch.');
    expect(texts()).toEqual(['Heute war ich im Wald. Das war schön, danke.']);
  });

  it.each(['Schreib in mein Tagebuch', 'Liebes Tagebuch', 'Ich möchte einen Tagebucheintrag machen'])('asks what to write after "%s"', async (s) => {
    const a = await say(s);
    expect(a!.said).toBe('Was möchtest du aufschreiben?');
    expect((await then(a, 'fertig'))!.said).toBe('Okay, ich schreibe nichts auf.');
    expect(db.rows).toEqual([]);
  });
});

describe('reading', () => {
  beforeEach(() => {
    db.rows = [on(2025, 11, 24, 18, 'Voriges Weihnachten'), on(2026, 11, 21, 9, 'Montag davor'), on(2026, 11, 28, 9, 'Am Montag'), on(2026, 11, 29, 22, 'Gestern Abend'), on(2026, 11, 30, 8, 'Heute früh')];
  });
  it.each([
    ['Lies mein Tagebuch von gestern vor', 'Gestern um 22 Uhr: Gestern Abend.'],
    ['Lies mir mein Tagebuch von heute vor', 'Heute um 8 Uhr: Heute früh.'],
    ['Was habe ich am Montag ins Tagebuch geschrieben?', 'Vorgestern um 9 Uhr: Am Montag.'],
    ['Lies mein Tagebuch von letzter Woche vor', 'Am Montag, 21. Dezember um 9 Uhr: Montag davor.'],
    ['Lies mein Tagebuch vom 24. Dezember vor', 'Am Donnerstag, 24. Dezember steht nichts in deinem Tagebuch.'],
    ['Mein Tagebuch von gestern vorlesen', 'Gestern um 22 Uhr: Gestern Abend.'],
    ['Lies meinen letzten Tagebucheintrag vor', 'Heute um 8 Uhr: Heute früh.'],
  ])('answers "%s"', async (said, want) => {
    expect(await say(said)).toEqual({ said: want, own: true });
  });

  it('looks back, not ahead', () => {
    const day = (s: string) => pastDay(s)!.from.toLocaleDateString('de-DE');
    expect(day('am Freitag')).toBe('25.12.2026');
    expect(day('am Mittwoch')).toBe('30.12.2026');
    expect(day('letzten Mittwoch')).toBe('23.12.2026');
    expect(day('am 31. Dezember')).toBe('31.12.2025');
    expect(day('letztes Wochenende')).toBe('26.12.2026');
  });

  it('reads the last few without a day, oldest first, and not endlessly', async () => {
    expect((await say('Lies mein Tagebuch vor'))!.said).toBe('Vorgestern um 9 Uhr: Am Montag. Gestern um 22 Uhr: Gestern Abend. Heute um 8 Uhr: Heute früh.');
    db.rows = Array.from({ length: 12 }, (_, i) => on(2026, 11, 30, i, `Nummer ${i}`));
    expect((await say('Lies mein Tagebuch von heute vor'))!.said).toMatch(/Nummer 9\. Den Rest findest du auf der Tagebuch-Seite\.$/);
    db.rows = [on(2026, 11, 30, 8, 'x'.repeat(5000))];
    expect((await say('Lies mein Tagebuch vor'))!.said.length).toBeLessThan(1700);
  });

  it('says when there is nothing, or it cannot be opened', async () => {
    db.rows = [];
    expect((await say('Lies mein Tagebuch vor'))!.said).toBe('Dein Tagebuch ist noch leer.');
    db.broken = true;
    expect((await say('Lies mein Tagebuch vor'))!.said).toBe('Ich komme gerade nicht an dein Tagebuch.');
  });

  it.each(['Öffne mein Tagebuch', 'Zeig mir mein Tagebuch', 'Tagebuch öffnen'])('opens the page for "%s"', async (s) => {
    await say(s);
    expect(shown).toEqual(['diary']);
  });
});

describe('the week', () => {
  beforeEach(() => void (db.rows = [on(2026, 11, 20, 9, 'Zu alt'), on(2026, 11, 29, 9, 'Gestern gut')]));
  it('is summed up by Gemma only', async () => {
    expect((await say('Fasse meine Woche im Tagebuch zusammen'))!).toEqual({ said: 'Du hattest eine gute Woche.', own: true });
    expect(asked[0][1]).toEqual({ own: true });
    expect(asked[0][0]).toContain('Gestern gut');
    expect(asked[0][0]).not.toContain('Zu alt');
  });
  it('says so without Gemma or an answer', async () => {
    gemma = false;
    expect((await say('Fasse meine Woche im Tagebuch zusammen'))!.said).toContain('nur Gemma');
    expect(asked).toEqual([]);
    [gemma, reply] = [true, ''];
    expect((await say('Fasse meine Woche im Tagebuch zusammen'))!.said).toContain('nicht geantwortet');
  });
});

describe('deleting', () => {
  beforeEach(() => void (db.rows = [on(2026, 11, 28, 9, 'Alt'), on(2026, 11, 29, 20, 'Neu')]));
  it('deletes only the last one, and only after a yes', async () => {
    const a = await say('Lösch den letzten Tagebucheintrag');
    expect(a!.said).toBe('Soll ich den Eintrag von gestern um 20 Uhr wirklich löschen? Er beginnt mit: Neu');
    expect(db.rows).toHaveLength(2);
    expect((await then(a, 'nein'))!.said).toBe('Okay, er bleibt.');
    expect(await then(a, 'wie spät ist es')).toBeNull();
    expect(db.rows).toHaveLength(2);
    expect((await then(a, 'ja'))!.said).toBe('Gelöscht.');
    expect(texts()).toEqual(['Alt']);
  });
  it.each(['Lösch mein Tagebuch', 'Lösch alle Tagebucheinträge', 'Tagebuch löschen', 'Lösch den Tagebucheintrag von Montag'])('leaves "%s" to the page', async (s) => {
    const a = await say(s);
    expect(a!.next).toBeUndefined();
    expect(shown).toEqual(['diary']);
    expect(db.rows).toHaveLength(2);
  });
});

it('names days', () => expect(dayName(new Date(2025, 0, 1).getTime())).toBe('am Mittwoch, 1. Januar 2025'));
