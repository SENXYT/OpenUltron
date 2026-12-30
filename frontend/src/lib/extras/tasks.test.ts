import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addTasks, openTasks, readTasks, sayTasks, saveTasks, stamp, tasks } from './tasks';
import type { Ctx } from './types';

const show = vi.fn();
const ctx: Ctx = { own: false, signal: new AbortController().signal, ai: async () => '', gemma: async () => false, show };
const say = (s: string) => tasks.answer(s, ctx);
const texts = () => openTasks().map((t) => t.text);
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  show.mockClear();
});

it('puts things on the list', async () => {
  expect((await say('Ultron, setz bitte Milch, Eier und Brot auf die Einkaufsliste.'))?.said).toBe('Milch, Eier und Brot stehen auf deiner Liste.');
  expect(texts()).toEqual(['Milch', 'Eier', 'Brot']);
  await say('Neue Aufgabe: Mama und Papa anrufen');
  await say('Schreib auf meine Liste: Steuer machen');
  await say('Füge Müll rausbringen zu meinen Aufgaben hinzu');
  expect(texts().slice(3)).toEqual(['Mama und Papa anrufen', 'Steuer machen', 'Müll rausbringen']);
  expect((await say('Setz milch auf die Liste'))?.said).toBe('milch steht schon auf deiner Liste.');
  expect(texts()).toHaveLength(6);
});
it('reads it out and opens it', async () => {
  expect((await say('Was steht auf meiner Liste?'))?.said).toBe('Auf deiner Liste steht nichts mehr.');
  addTasks(['Milch', 'Steuer machen']);
  expect((await say('Was muss ich heute noch erledigen?'))?.said).toBe('Auf deiner Liste stehen noch 2 Sachen: Milch und Steuer machen.');
  await say('Zeig mir meine Aufgaben');
  expect(show).toHaveBeenCalledWith('tasks');
  addTasks(['a1', 'a2', 'a3', 'a4', 'a5']);
  expect(sayTasks()).toMatch(/und mehr\.$/);
});
it('ticks off what it knows, and asks when it is not sure', async () => {
  addTasks(['Mama anrufen', 'Papa anrufen', 'Milch']);
  expect((await say('Hak Milch ab'))?.said).toBe('Abgehakt: Milch. Noch 2 offen.');
  const which = await say('Hak anrufen ab');
  expect(which?.said).toBe('Welche meinst du: Mama anrufen und Papa anrufen?');
  expect((await which!.next!('Mama', ctx))?.said).toBe('Abgehakt: Mama anrufen. Noch 1 offen.');
  expect((await say('Papa anrufen ist erledigt'))?.said).toContain('alles erledigt');
  expect(tasks.hears('Die Sache ist erledigt')).toBe(false);
});
it('deletes only after a yes', async () => {
  addTasks(['Milch', 'Brot']);
  const q = await say('Lösche meine Einkaufsliste');
  expect(q?.said).toContain('2 Einträge');
  expect((await q!.next!('Nein', ctx))?.said).toContain('stehen');
  expect(readTasks()).toHaveLength(2);
  expect(await q!.next!('Wie spät ist es?', ctx)).toBeNull();
  expect((await q!.next!('Ja', ctx))?.said).toBe('Gelöscht.');
  expect(readTasks()).toEqual([]);
});
it('leaves other sentences alone', () => {
  for (const s of ['Schreib in Notes eine Einkaufsliste mit Milch', 'Schreib eine Liste mit zehn Städten', 'Schreib Mama eine Nachricht', 'Was ist eine To-do-Liste?', 'Wie löse ich diese Aufgabe?', 'Erinnere mich an die Milch', 'Lösche den Timer', 'Was soll ich heute kochen?', 'Schreib auf Englisch: Hallo', 'Zeig mir eine Liste der Kanzler', 'Welche Aufgaben hat der Bundestag?', 'Das ist erledigt', 'Pack die Koffer'])
    expect(tasks.hears(s), s).toBe(false);
});
it('survives broken and full storage', () => {
  localStorage.setItem('ultron.phone.tasks', '{"a":1');
  expect(readTasks()).toEqual([]);
  localStorage.setItem('ultron.phone.tasks', '[null,{"id":"1","text":"Milch","at":1},{"text":3}]');
  expect(readTasks()).toHaveLength(1);
  saveTasks(Array.from({ length: 300 }, (_, i) => ({ id: `${i}`, text: `T${i}`, at: i, done: i < 5 ? i + 1 : undefined })));
  addTasks(['Neu']);
  expect(readTasks()).toHaveLength(300);
  expect(readTasks()[0].text).toBe('T1');
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('full'); } });
  expect(addTasks(['x'])).toBe(-1);
});

describe('the ones you just talked about', () => {
  const talk = 'Nutzer: Ich muss Mathe machen, den Müll rausbringen und Oma anrufen.\nAssistent: Alles klar, drei Aufgaben.';
  const go = (said: string, ai: string, heard = talk) => tasks.answer(said, { own: false, signal: new AbortController().signal, ai: async (q: string) => (expect(q).toContain(heard), ai), gemma: async () => false, show: () => {}, talk: () => heard });
  it.each(['Setz die Aufgaben auf die Liste', 'Setze 3 Aufgaben in die Liste', 'Pack die drei Aufgaben in die Aufgabenliste', 'Schreib das auf die Liste', 'Setz sie auf meine Liste'])('%s', async (said) => {
    saveTasks([]);
    expect((await go(said, '1. Mathe machen\n- Müll rausbringen\nOma anrufen\n'))!.said).toBe('Mathe machen, Müll rausbringen und Oma anrufen stehen auf deiner Liste.');
    expect(readTasks().map((t) => t.text)).toEqual(['Mathe machen', 'Müll rausbringen', 'Oma anrufen']);
  });
  it('asks when it is not clear', async () => {
    saveTasks([]);
    for (const ai of ['keine', '', 'Ich habe leider keine Aufgaben gefunden. '.repeat(6)]) expect((await go('Setz die Aufgaben auf die Liste', ai))!.said).toContain('nicht sicher');
    expect(readTasks()).toEqual([]);
  });
});

it('keeps until when', async () => {
  saveTasks([]);
  await tasks.answer('Setz Mathe S. 42 bis morgen auf die Liste', { own: false, signal: new AbortController().signal, ai: async () => '', gemma: async () => false, show: () => {} });
  const d = new Date();
  expect(readTasks()).toMatchObject([{ text: 'Mathe S. 42', due: stamp(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1), false) }]);
  addTasks([{ text: 'Aufsatz', due: 'Freitag', subject: 'Deutsch' }]);
  expect(readTasks()[1]).toMatchObject({ text: 'Aufsatz', subject: 'Deutsch' });
  expect(readTasks()[1].due).toBeUndefined();
});
