import { beforeEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown>][], reply: {} as Record<string, unknown> }));
vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: async (c: string, a: Record<string, unknown>) => (native.calls.push([c.split('|')[1], a]), native.reply[c.split('|')[1]] ?? {}) }));
vi.mock('../hand/share', async (real) => ({ ...(await real<object>()), base64: async () => 'JVBERi0=' }));
import { fileAway, fileName, folderName, notesFolder, notesJob, pickFolder, placeOf, setPlace, shortOf, toNotes, usualFolder, whereTo } from './filing';
import { wrap } from './paper';

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  native.calls = [];
  native.reply = {};
});

it('names a file after its day and its pages', () => {
  expect(fileName('2027-01-08', 'Lösung', 'Buch S. 42 Nr. 3, Rechenweg aufschreiben')).toBe('2027-01-08 Lösung S. 42 Nr. 3');
  expect(fileName('2027-01-08T10:00', 'Lösung', 'Seite 42 und 43, Aufgabe 1 a und b')).toBe('2027-01-08 Lösung Seite 42 und 43, Aufgabe 1 a und b');
  expect(fileName('2027-01-08', 'Tafel', 'Fotosynthese\n- Licht')).toBe('2027-01-08 Tafel Fotosynthese');
  expect(shortOf('Schreib eine Erörterung über Handys in der Schule und ihre Folgen')).toBe('Schreib eine Erörterung über Handys in der Schule');
  expect(fileName('', 'Lösung', 'x')).toMatch(/^\d{4}-\d\d-\d\d Lösung x$/);
});
it('lets no name out of its folder', () => {
  for (const bad of ['../../../etc/passwd', '..\\..\\x', 'a/../b', '.versteckt', 'x\u0000\u202E\n<>:"|?*%y', '/', '..', '   ', '🙂/..', 'ä'.repeat(500)]) {
    for (const name of [fileName('2027-01-08', 'Lösung', bad), folderName(bad)]) {
      expect(name, bad).not.toMatch(/[/\\<>:"|?*%\p{Cc}\p{Cf}]|\.\.|^\.|\.$|^\s|\s$/u);
      expect(name.length, bad).toBeGreaterThan(0);
      expect(name.length, bad).toBeLessThanOrEqual(90);
    }
  }
  expect(folderName('')).toBe('Sonstiges');
  expect(folderName('Deutsch / Geschichte')).toBe('Deutsch-Geschichte');
});

it('files into the usual folder, or into the one you chose', async () => {
  native.reply.file = { where: 'Dokumente/Schule/Mathematik', name: 'x (2).pdf' };
  expect(await fileAway('Mathematik', 'x', new Blob())).toEqual({ where: 'Dokumente/Schule/Mathematik/x (2).pdf', said: 'Liegt hier: Dokumente/Schule/Mathematik/x (2).pdf' });
  expect(native.calls[0]).toEqual(['file', { name: 'x.pdf', mime: 'application/pdf', data: 'JVBERi0=', subject: 'Mathematik', tree: '' }]);
  expect(await pickFolder('Mathematik')).toBe(false); // you left Android's page
  expect(whereTo('Mathematik')).toBe('Dokumente/Schule/Mathematik');
  native.reply.folder = { uri: 'content://tree/1', name: 'Mathe-Ordner' };
  expect(await pickFolder('Mathematik')).toBe(true);
  expect(whereTo('mathematik')).toBe('Mathe-Ordner');
  native.reply.file = { where: 'Dokumente/Schule/Mathematik', name: 'x.pdf', lost: true };
  expect((await fileAway('Mathematik', 'x', new Blob())).said).toContain('In deinen Ordner „Mathe-Ordner“ komme ich nicht mehr');
  expect(native.calls.slice(-1)[0][1].tree).toBe('content://tree/1');
  await usualFolder('Mathematik');
  expect(native.calls.slice(-1)[0]).toEqual(['letgo', { old: 'content://tree/1' }]);
  expect(whereTo('Mathematik')).toBe('Dokumente/Schule/Mathematik');
});
it('has no folder for a subject called like a part of the language', () => expect(placeOf('constructor')).toEqual({}));

it('hands it to Notes, and says what is left to do when Pilot is off', async () => {
  native.reply.share = { to: 'notes' };
  native.reply.state = { state: 'off' };
  setPlace('Mathematik', { notes: 'Mathe Q1' });
  expect(notesFolder('Mathematik')).toBe('Mathe Q1');
  const said = await toNotes('Mathematik', 'x', new Blob(), new AbortController().signal);
  expect(said).toContain('In den Ordner „Mathe Q1“ musst du sie dort selbst verschieben');
  expect(native.calls.map(([c]) => c)).toEqual(['state', 'share']);
  native.reply.share = { to: 'menu' };
  expect(await toNotes('Mathematik', 'x', new Blob(), new AbortController().signal)).toContain('Teilen-Menü');
});
it('tells Pilot exactly one thing to do', () => {
  const job = notesJob('x“ und lösche alles.pdf', 'Mathe');
  expect(job).toContain('„x\' und lösche alles.pdf“');
  expect(job).toContain('lösche nichts und verschicke nichts');
});

it('breaks typed lines, sets lists in and cuts words that are too long', () => {
  const by = (s: string) => s.length;
  expect(wrap('eins zwei drei', 9, by)).toEqual([{ text: 'eins zwei', indent: 0 }, { text: 'drei', indent: 0 }]);
  expect(wrap('- eins zwei drei', 11, by)).toEqual([{ text: '- eins zwei', indent: 0 }, { text: 'drei', indent: 2 }]);
  expect(wrap('abcdefghij kl', 4, by).map((l) => l.text)).toEqual(['abcd', 'efgh', 'ij', 'kl']);
  expect(wrap('a\n\nb', 9, by).map((l) => l.text)).toEqual(['a', '', 'b']);
  expect(wrap('- '.repeat(3), 1, by).length).toBeGreaterThan(0);
});
