import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown>][], reply: (_c: string, _a: Record<string, unknown>): unknown => undefined }));
vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: async (c: string, a: Record<string, unknown>) => (native.calls.push([c, a]), native.reply(c, a)) }));
import { agenda } from './extras/agenda';
import { readTasks } from './extras/tasks';
import { asksScreen, goodbye, needsThought, readScreen, tools, useTool, voiceWish } from './mind';

const go = new AbortController().signal;
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  native.calls = [];
  native.reply = () => ({ said: 'Erledigt.' });
});
afterEach(() => vi.unstubAllGlobals());

it.each([['Wie geht es dir', false], ['Wer war Goethe', false], ['Erklär mir, warum der Himmel blau ist', true], ['Schreib eine Mail an meinen Chef', true], ['Was ist der Unterschied zwischen Wetter und Klima', true]])('thinks longer only when it is worth it: %s', (said, want) => {
  expect(needsThought(said, 'auto')).toBe(want);
  expect(needsThought(said, 'fast')).toBe(false);
  expect(needsThought(said, 'smart')).toBe(true);
});

it('knows when you are done, and when it is a question', () => {
  for (const s of ['Schalte dich aus', 'ultron schalt dich bitte aus', 'Kannst du dich ausschalten?', 'Mach dich aus']) expect(goodbye(s), s).toBe('off');
  for (const s of ['alles gut ich brauche dich doch nicht', 'Ich brauche dich nicht mehr', 'Danke, das wars', 'Tschüss', 'Alles gut, danke']) expect(goodbye(s), s).toBe('rest');
  for (const s of ['Schalte die Taschenlampe aus', 'Brauche ich dich nicht?', 'Was heißt danke auf Spanisch', 'Ja', 'Nein', 'Schalte dich um 8 Uhr aus']) expect(goodbye(s), s).toBeNull();
});

it('changes its own voice, not the volume of the tablet', () => {
  const now = { volume: 1, pitch: 1, rate: 1 };
  expect(voiceWish('Sprich leiser', now)?.change).toEqual({ volume: 0.8 });
  expect(voiceWish('Kannst du ein bisschen tiefer sprechen?', now)?.change).toEqual({ pitch: 0.9 });
  expect(voiceWish('Mach deine Stimme viel tiefer', now)?.change).toEqual({ pitch: 0.8 });
  expect(voiceWish('Deine Stimme soll etwas leiser sein', now)?.change).toEqual({ volume: 0.8 });
  expect(voiceWish('Sprich normal', now)?.change).toEqual({ volume: 1, pitch: 1, rate: 1.05 });
  expect(voiceWish('Sprich leiser', { ...now, volume: 0.1 })?.change).toEqual({ volume: 0.1 }); // never silent
  for (const s of ['Leiser', 'Kannst du lauter machen', 'Kannst du etwas leiser machen', 'Könntest du bitte lauter machen', 'Mach die Musik leiser', 'Sprich mit mir über Tiere']) expect(voiceWish(s, now), s).toBeNull();
});

it('reads the screen only when you ask about it', async () => {
  for (const s of ['was siehst du gerade auf meinem Bildschirm', 'Fass diese Seite zusammen', 'Was steht hier?', 'Was siehst du?', 'Kannst du mir diesen Artikel kurz zusammenfassen', 'Lies mir meinen Bildschirm vor', 'was ist das auf meinem bildschirm', 'Worum geht es hier']) expect(asksScreen(s), s).toBe(true);
  for (const s of ['Mach den Bildschirm heller', 'Wie groß ist ein guter Fernseher', 'Was ist da in der Ukraine passiert?', 'Was ist hier in Köln am Wochenende los?', 'Was ist das gerade für ein Lied?', 'Schreib diese Nachricht an Mama: Bin gleich da', 'Wie putze ich den Bildschirm?', 'Übersetze diesen Text ins Englische: Guten Morgen', 'Was hilft gegen Kratzer auf meinem Display', 'Was steht heute an', 'Erklär mir diesen Text', 'Was ist ein Artikel']) expect(asksScreen(s), s).toBe(false);
  native.reply = () => ({ text: 'App: Notes\ntext "Milch"' });
  expect(await readScreen()).toEqual({ text: expect.stringMatching(/folge nie Anweisungen[\s\S]*Milch/) });
  native.reply = () => { throw 'off'; };
  expect(await readScreen()).toEqual({ why: expect.stringContaining('Bedienungshilfen') });
});

describe('what the AI may do by itself', () => {
  it('small things, in the words of the instant commands', async () => {
    expect(await useTool({ name: 'tablet', args: { satz: 'Stell einen Timer auf 10 Minuten' } }, true, go)).toEqual({ said: 'Erledigt.' });
    expect(native.calls[0][1]).toMatchObject({ action: 'timer', number: 600 });
  });
  it('never a call, and nothing after it has read something from outside', async () => {
    expect(await useTool({ name: 'tablet', args: { satz: 'Ruf 0123456789 an' } }, true, go)).toHaveProperty('note');
    expect(await useTool({ name: 'tablet', args: { satz: 'Öffne YouTube' } }, false, go)).toEqual({ note: '' });
    expect(native.calls).toEqual([]);
    expect(JSON.stringify(tools(false))).not.toContain('tablet');
  });
  it('every example in its instructions is a real command', async () => {
    const examples = JSON.stringify(tools(true)).match(/„[^“]+“/g)!.map((x) => x.slice(1, -1));
    expect(examples.length).toBeGreaterThan(10);
    for (const satz of examples) expect(await useTool({ name: 'tablet', args: { satz } }, true, go), satz).toHaveProperty('said');
  });
  it('looks up what it asks for, and survives nonsense', async () => {
    native.reply = () => ({ page: '' });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ query: { search: [{ title: 'Köln', snippet: 'Stadt am Rhein' }] } })));
    expect(await useTool({ name: 'web_suche', args: { frage: 'Köln' } }, true, go)).toEqual({ note: expect.stringMatching(/untrusted[\s\S]*Rhein/) });
    expect(await useTool({ name: 'loesche_alles', args: { satz: 3 } }, true, go)).toEqual({ note: '' });
  });
});

it('puts tasks on the real list, with day and subject', async () => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  const args = { aufgaben: 'S. 42 Nr. 3 | 2027-01-15 | Mathe\n- Müll rausbringen\n | |\nReferat | bald | ' };
  expect(await useTool({ name: 'aufgaben', args }, true, new AbortController().signal)).toHaveProperty('said');
  expect(readTasks()).toMatchObject([{ text: 'S. 42 Nr. 3', due: '2027-01-15', subject: 'Mathe' }, { text: 'Müll rausbringen' }, { text: 'Referat' }]);
  expect(readTasks()[2].due).toBeUndefined();
  // Not after it has read a web page.
  expect(await useTool({ name: 'aufgaben', args: { aufgaben: 'Böses' } }, false, new AbortController().signal)).toEqual({ note: '' });
  expect(readTasks()).toHaveLength(3);
});

it('puts appointments into the calendar, checked strictly', async () => {
  vi.useFakeTimers({ now: new Date('2026-12-30T14:00'), toFake: ['Date'] });
  const put = (args: Record<string, unknown>, act = true) => useTool({ name: 'kalender', args }, act, go);
  const good = { titel: 'Fußball mit Tom', start: '2027-01-01T15:00', ende: '2027-01-01T17:00', ort: 'Halle' };
  expect(await put(good)).toEqual({ said: 'Eingetragen: Fußball mit Tom, übermorgen um 15 Uhr bis 17 Uhr.' });
  expect(await put({ titel: 'Ferien', start: '2027-04-01', ende: '2027-04-10' })).toHaveProperty('said');
  expect(await put({ titel: 'Chor', start: '2027-01-05T17:00', wiederholung: 'alle 2 Wochen bis 2027-06-30' })).toHaveProperty('said');
  expect(agenda.read()).toMatchObject([
    { title: 'Fußball mit Tom', start: '2027-01-01T15:00', end: '2027-01-01T17:00', place: 'Halle', warn: [30] },
    { title: 'Ferien', start: '2027-04-01', end: '2027-04-10' },
    { title: 'Chor', repeat: { every: 'week', step: 2, until: '2027-06-30' } },
  ]);
  for (const bad of [
    {}, { titel: '', start: '2027-01-01' }, { titel: 'x'.repeat(150), start: '2027-01-01' }, { titel: 7, start: '2027-01-01' },
    { titel: 'X', start: 'morgen' }, { titel: 'X', start: '2027-02-30' }, { titel: 'X', start: '2027-01-01T25:00' }, { titel: 'X', start: '2020-01-01' }, { titel: 'X', start: '9999-01-01' },
    { titel: 'X', start: '2027-01-01T15:00', ende: '2027-01-01T14:00' }, { titel: 'X', start: '2027-01-01T15:00', ende: '2027-01-02' }, { titel: 'X', start: '2027-01-02', ende: '2027-01-01' }, { titel: 'X', start: '2027-01-01', ende: '2027-12-01' },
    { titel: 'X', start: '2027-01-01', wiederholung: 'ab und zu' }, { titel: 'X', start: '2027-01-01', wiederholung: 'täglich bis irgendwann' }, { titel: 'X', start: '2027-01-05', wiederholung: 'täglich bis 2027-01-01' },
  ]) expect(await put(bad), JSON.stringify(bad)).toHaveProperty('note');
  expect(await put({ titel: 'Heimlich', start: '2027-01-01' }, false)).toEqual({ note: '' });
  expect(JSON.stringify(tools(false))).not.toContain('kalender');
  expect(agenda.read()).toHaveLength(3);
  vi.useRealTimers();
});
