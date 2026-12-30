import { beforeEach, describe, expect, it, vi } from 'vitest';

const files = vi.hoisted(() => ({ dropped: [] as string[], ids: [] as string[] }));
vi.mock('./files', () => ({ dropFile: async (id: string) => void files.dropped.push(id), fileIds: async () => files.ids }));
import { KEPT } from '../extras/keep';
import { readTasks, saveTasks, taskShelf, type Task } from '../extras/tasks';
import { addHomework, dropGone, homeworkShelf, openHomework, setWork, takeOver, watchHomework, workOf } from './homework';
import { saveSchool, type Homework, type Lesson } from './school';

const NOW = new Date(2027, 0, 6, 10);
const hw = (id: string, text: string, due: string, more: Partial<Homework> = {}): Homework => ({ id, subject: 'M', text, due, given: '2027-01-04', done: false, ...more });
const lesson: Lesson = { date: '2027-01-06', from: '07:35', to: '08:20', subject: 'M', name: 'Mathematik', room: '', kind: 'normal', info: '' };
const from = (...homework: Homework[]) => saveSchool({ at: 1, lessons: [lesson], exams: [], homework, notes: [] });
const edit = (id: string, patch: Partial<Task>) => saveTasks(readTasks().map((t) => (t.id === id ? { ...t, ...patch } : t)));
let kept: Map<string, string>, writes: number;
beforeEach(() => {
  kept = new Map();
  writes = 0;
  files.dropped = [];
  files.ids = [];
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => (writes++, kept.set(k, v)), removeItem: (k: string) => kept.delete(k) });
  vi.stubGlobal('window', new EventTarget());
});

describe('homework from WebUntis', () => {
  it('becomes a task: open, due today or later', () => {
    from(hw('1', 'S. 42 Nr. 3', '2027-01-06'), hw('2', 'alt', '2027-01-05'), hw('3', 'schon fertig', '2027-01-08', { done: true }), hw('4', 'S. 50', '2027-01-08', { subject: 'Ku' }));
    expect(takeOver(NOW)).toBe(true);
    expect(readTasks()).toMatchObject([
      { id: 'untis-1', untis: '1', text: 'S. 42 Nr. 3', subject: 'Mathematik', due: '2027-01-06' },
      { id: 'untis-4', untis: '4', text: 'S. 50', subject: 'Ku', due: '2027-01-08' },
    ]);
    const before = writes;
    takeOver(NOW);
    expect(writes).toBe(before); // nothing new: nothing written
  });
  it('takes over what the teacher changes, but not over what you did', () => {
    from(hw('1', 'S. 42', '2027-01-08'));
    takeOver(NOW);
    edit('untis-1', { due: '2027-01-07' }); // you want it done a day earlier
    takeOver(NOW);
    expect(readTasks()[0].due).toBe('2027-01-07');
    from(hw('1', 'S. 42 und 43', '2027-01-08'));
    takeOver(NOW);
    expect(readTasks()[0]).toMatchObject({ text: 'S. 42 und 43', due: '2027-01-07' });
    from(hw('1', 'S. 42 und 43', '2027-01-11'));
    takeOver(NOW);
    expect(readTasks()[0].due).toBe('2027-01-11');
  });
  it('leaves deleted what you deleted, and ticked what you ticked', () => {
    from(hw('1', 'S. 42', '2027-01-08'), hw('2', 'S. 43', '2027-01-08'));
    takeOver(NOW);
    edit('untis-2', { done: 5 });
    saveTasks(readTasks().filter((t) => t.id !== 'untis-1'));
    from(hw('1', 'S. 42 neu', '2027-01-09'), hw('2', 'S. 43 neu', '2027-01-09'));
    takeOver(NOW);
    expect(readTasks()).toMatchObject([{ id: 'untis-2', text: 'S. 43 neu', done: 5 }]);
  });
  it('ticks once what was ticked in WebUntis', () => {
    from(hw('1', 'S. 42', '2027-01-08'));
    takeOver(NOW);
    from(hw('1', 'S. 42', '2027-01-08', { done: true }));
    takeOver(NOW);
    expect(readTasks()[0].done).toBe(NOW.getTime());
    edit('untis-1', { done: undefined });
    takeOver(NOW);
    expect(readTasks()[0].done).toBeUndefined();
  });
  it('does not double what you said yourself', () => {
    from(hw('1', 'S. 42 Nr. 3', '2027-01-08'));
    addHomework({ subject: 'Mathe', text: 's. 42 nr. 3' });
    takeOver(NOW);
    expect(readTasks()).toHaveLength(1);
  });
  it('keeps the whole of a long one, and writes the subject out once the timetable is there', () => {
    saveSchool({ at: 1, lessons: [], exams: [], homework: [hw('1', 'Lies den Text. '.repeat(40), '2027-01-08')], notes: [] });
    takeOver(NOW);
    expect(readTasks()[0]).toMatchObject({ subject: 'M' });
    expect(readTasks()[0].text.length).toBeGreaterThan(500);
    from(hw('1', 'Lies den Text. '.repeat(40), '2027-01-08'));
    takeOver(NOW);
    expect(readTasks()[0].subject).toBe('Mathematik');
  });
  it('follows every change while it runs, without going round in circles', () => {
    vi.useFakeTimers({ now: NOW });
    const stop = watchHomework();
    let told = 0;
    window.addEventListener(KEPT, () => told++);
    from(hw('1', 'S. 42', '2027-01-08'));
    expect(readTasks()).toHaveLength(1);
    expect(told).toBeLessThan(6);
    stop();
    from(hw('1', 'S. 42', '2027-01-08'), hw('2', 'S. 43', '2027-01-08'));
    expect(readTasks()).toHaveLength(1);
    vi.useRealTimers();
  });
  it('survives a full tablet and broken data', () => {
    from(hw('1', 'S. 42', '2027-01-08'));
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: () => { throw new Error('full'); } });
    expect(takeOver(NOW)).toBe(false);
    expect(readTasks()).toEqual([]);
    kept.set('ultron.phone.homework', '{');
    expect(() => watchHomework()()).not.toThrow();
  });
});

it('drops photos and solution with the task, and never because a list is unreadable', async () => {
  const { task } = addHomework({ subject: 'Mathe', text: 'S. 1' })!;
  const other = addHomework({ subject: 'Mathe', text: 'S. 2' })!.task;
  setWork(task.id, { photos: [{ id: 'a', name: '', at: 1 }, { id: 'b', name: '', at: 1 }], solution: 'x' });
  setWork(other.id, { photos: [{ id: 'c', name: '', at: 1 }] });
  const raw = kept.get(taskShelf.key)!;
  kept.set(taskShelf.key, '{broken');
  await dropGone();
  expect(files.dropped).toEqual([]);
  kept.set(taskShelf.key, raw);
  saveTasks(readTasks().filter((t) => t.id !== task.id));
  await dropGone();
  expect(files.dropped).toEqual(['a', 'b']);
  expect(workOf(task.id)).toEqual({ id: task.id, photos: [] });
  expect(homeworkShelf.read()).toHaveLength(1);
});
it('lists the most urgent first, a subject by any of its names', () => {
  addHomework({ subject: 'Deutsch', text: 'ohne Datum' }, 1);
  addHomework({ subject: 'Mathematik', text: 'spät', due: '2027-02-01' }, 2);
  addHomework({ subject: 'Mathe', text: 'früh', due: '2027-01-07T08:00' }, 3);
  expect(openHomework().map((t) => t.text)).toEqual(['Früh', 'Spät', 'Ohne Datum']);
  expect(openHomework('mathe')).toHaveLength(2);
});

describe('two devices, both signed in at WebUntis', () => {
  const device = () => { kept = new Map(); from(hw('1', 'S. 42', '2027-01-08'), hw('2', 'S. 43', '2027-01-08')); return kept; };
  const on = (d: Map<string, string>) => void (kept = d);
  const share = (a: Map<string, string>, b: Map<string, string>) => {
    for (const [x, y] of [[a, b], [b, a]]) { on(x); const rows = taskShelf.rows(); on(y); taskShelf.merge(rows); }
  };
  it('what you ticked and deleted on one stays so when the other takes over later', () => {
    const a = device(); takeOver(NOW); edit('untis-1', { done: 5 }); saveTasks(readTasks().filter((t) => t.id !== 'untis-2'));
    const b = device(); takeOver(NOW);
    expect(readTasks()).toHaveLength(2);
    share(a, b);
    for (const d of [a, b]) { on(d); takeOver(NOW); expect(readTasks()).toMatchObject([{ id: 'untis-1', done: 5 }]); }
  });
  it('a change of the teacher does not untick it', () => {
    const a = device(); takeOver(NOW);
    const b = device(); takeOver(NOW);
    on(a); edit('untis-1', { done: 5 });
    on(b); from(hw('1', 'S. 42', '2027-01-09'), hw('2', 'S. 43', '2027-01-08')); takeOver(NOW);
    share(a, b);
    for (const d of [a, b]) { on(d); expect(readTasks().find((t) => t.id === 'untis-1')!.done).toBe(5); }
  });
  it('your own words for it on one, taken over on the other: once in the end', () => {
    const a = device(); addHomework({ subject: 'Mathe', text: 'S. 42' }); takeOver(NOW);
    const b = device(); takeOver(NOW);
    share(a, b);
    for (const d of [a, b]) { on(d); takeOver(NOW); }
    share(a, b);
    for (const d of [a, b]) { on(d); takeOver(NOW); expect(readTasks().map((t) => t.text).sort()).toEqual(['S. 42', 'S. 43']); }
  });
});
it('the same homework again for another day is a new one, and your own words are linked', () => {
  from(hw('1', 'Vokabeln lernen', '2027-01-12'));
  takeOver(NOW);
  edit('untis-1', { done: 5 });
  from(hw('1', 'Vokabeln lernen', '2027-01-12'), hw('9', 'Vokabeln lernen', '2027-01-19'));
  takeOver(NOW);
  expect(openHomework()).toMatchObject([{ id: 'untis-9', due: '2027-01-19' }]);
  const own = addHomework({ subject: 'Mathe', text: 'Blatt 3', due: '2027-01-20' })!.task;
  from(hw('10', 'Blatt 3', '2027-01-20'));
  takeOver(NOW);
  expect(readTasks().filter((t) => t.text === 'Blatt 3')).toMatchObject([{ id: own.id, untis: '10' }]);
  saveTasks(readTasks().filter((t) => t.id !== own.id)); // deleted: it stays away
  takeOver(NOW);
  expect(readTasks().some((t) => t.text === 'Blatt 3')).toBe(false);
});
