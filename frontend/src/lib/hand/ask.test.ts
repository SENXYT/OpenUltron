import { expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => undefined }));
import { handWish } from './ask';

it('opens the page', () => {
  for (const s of ['Öffne meine Handschrift', 'Ultron, zeig mir bitte meine Handschrift.', 'Meine Handschrift üben']) expect(handWish(s), s).toEqual({ open: true });
});
it('takes your words as they are, or a text for the AI', () => {
  expect(handWish('Schreib in meiner Handschrift: Liebe Oma, danke für das Geschenk!')).toEqual({ what: expect.objectContaining({ text: 'Liebe Oma, danke für das Geschenk!' }) });
  expect(handWish('Schreib mir mit meiner Schrift einen Brief an Oma')).toEqual({ what: expect.objectContaining({ ask: 'einen Brief an Oma' }) });
  expect(handWish('Schreib ein kurzes Gedicht über Katzen in meiner Handschrift')).toEqual({ what: expect.objectContaining({ ask: 'ein kurzes Gedicht über Katzen' }) });
  expect(handWish('Schreib in meiner Handschrift eine Einkaufsliste mit Milch, Eiern und Brot')).toEqual({ what: expect.objectContaining({ text: 'Einkaufsliste\n- Milch\n- Eier\n- Brot' }) });
});
it('takes what Ultron said last', () => {
  for (const s of ['Schreib das in meiner Handschrift', 'schreib mir das in meiner handschrift auf', 'Schreib deine Antwort in meiner Handschrift']) expect(handWish(s), s).toEqual({ what: expect.objectContaining({ last: true }) });
});
it('leaves everything else alone', () => {
  for (const s of ['Wie wird meine Handschrift besser?', 'Schreib in Notes: Hallo', 'Was ist eine schöne Handschrift', 'Mach die Schrift größer', 'Öffne YouTube']) expect(handWish(s), s).toBeNull();
});
