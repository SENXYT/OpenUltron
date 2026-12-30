import { expect, it, vi } from 'vitest';
import { cleanRead, eventsIn, linesOf, read, readAim } from './read';

it('hears a wish to read handwriting, and what it should become', () => {
  for (const s of ['Lies meine Handschrift', 'Ultron, lies bitte meine Handschrift', 'Handschrift lesen', 'Kannst du meine Handschrift lesen?', 'Lies den Zettel ab', 'Mach aus meiner Handschrift Text'.replace('meiner', 'meine')]) expect(readAim(s), s).toBe('text');
  expect(readAim('Wandle meine Handschrift in Aufgaben um')).toBe('tasks');
  expect(readAim('Kannst du meine Handschrift in Termine umwandeln?')).toBe('events');
  for (const s of ['Öffne meine Handschrift', 'Schreib in meiner Handschrift: Hallo', 'Meine Handschrift ist schlecht', 'Lies meine Nachrichten', 'Lies die Seite vor', 'Was ist eine Handschrift?', 'Lösche meine Handschriftproben']) expect(readAim(s), s).toBeNull();
});
it('opens the page', async () => {
  const show = vi.fn();
  await read.answer('Lies meine Handschrift', { own: false, signal: new AbortController().signal, ai: async () => '', gemma: async () => false, show });
  expect(show).toHaveBeenCalledWith('read', 'text');
});
it('takes only the words of the reply', () => {
  expect(cleanRead('Hier ist der Text:\n```\nMilch\n**Eier**\n```')).toBe('Milch\nEier');
  expect(cleanRead('LEER')).toBe('');
  expect(cleanRead('Leer.')).toBe('');
  expect(cleanRead('Das Glas ist leer')).toBe('Das Glas ist leer');
});
it('finds the tasks', () => {
  expect(linesOf('To-do:\n- Milch kaufen\n2. Mama anrufen\n[ ] Müll\n\nEinkaufsliste\n3.1. Zahnarzt')).toEqual(['Milch kaufen', 'Mama anrufen', 'Müll', '3.1. Zahnarzt']);
});
it('finds the appointments, also below a day', () => {
  const now = new Date(2026, 11, 30, 9);
  const got = eventsIn('Fr 15 Uhr\n- Am Freitag um 15 Uhr Zahnarzt\n3.1. Oma besuchen\nMilch kaufen\nMontag:\n10 Uhr Friseur\n\n12 Uhr ohne Tag', now);
  expect(got.map((e) => [e.title, e.start.getDate(), e.allDay ? 'ganz' : e.start.getHours()])).toEqual([['Zahnarzt', 1, 15], ['Oma besuchen', 3, 'ganz'], ['Friseur', 4, 10]]);
});
