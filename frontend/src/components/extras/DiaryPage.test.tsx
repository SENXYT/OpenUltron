import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { byDay, DiaryList, exportName, exportText } from './DiaryPage';

vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: vi.fn() }));

const now = new Date(2026, 11, 30, 20, 0);
const list = [
  { id: 'a', at: new Date(2026, 11, 29, 9, 5).getTime(), text: 'Im Wald' },
  { id: 'b', at: new Date(2026, 11, 30, 8, 0).getTime(), text: 'Kaffee mit Tom', mood: 4, kind: 'evening' as const },
  { id: 'c', at: new Date(2026, 11, 29, 21, 0).getTime(), text: 'Regen' },
];
const nothing = () => undefined;
const html = (days: ReturnType<typeof byDay>, editing: (typeof list)[number] | null = null) =>
  renderToStaticMarkup(<DiaryList days={days} editing={editing} onEdit={nothing} onSave={nothing} onDelete={nothing} />);

it('groups by day, newest first', () => {
  expect(byDay(list, '', now).map(([d, l]) => [d, l.map((e) => e.id)])).toEqual([['heute', ['b']], ['gestern', ['c', 'a']]]);
});
it('finds by all words, also by the day', () => {
  expect(byDay(list, 'tom kaffee', now).flatMap(([, l]) => l.map((e) => e.id))).toEqual(['b']);
  expect(byDay(list, 'gestern wald', now).flatMap(([, l]) => l.map((e) => e.id))).toEqual(['a']);
  expect(byDay(list, 'schnee', now)).toEqual([]);
});
it('shows entries with edit and delete, or the field being edited', () => {
  const page = html(byDay(list, '', now));
  expect(page).toContain('Abend-Check · Stimmung 4 von 5');
  expect(page.match(/Bearbeiten/g)).toHaveLength(3);
  expect(page.match(/Löschen/g)).toHaveLength(3);
  const editing = html(byDay(list, '', now), list[0]);
  expect(editing).toContain('<textarea');
  expect(editing.match(/Bearbeiten<\/button>/g)).toHaveLength(2);
});
it('writes a text file of everything, oldest first', () => {
  expect(exportName(now)).toBe('Tagebuch 2026-12-30.txt');
  expect(exportText(list)).toBe(
    'Dienstag, 29. Dezember 2026, 09:05 Uhr\nIm Wald\n\nDienstag, 29. Dezember 2026, 21:00 Uhr\nRegen\n\nMittwoch, 30. Dezember 2026, 08:00 Uhr, Stimmung 4 von 5\nKaffee mit Tom\n',
  );
});
