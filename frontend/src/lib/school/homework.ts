/**
 * Your homework. Each is a task with a subject (lib/extras/tasks.ts); what belongs to it, the photos and the solution, is
 * here and stays on this device. What WebUntis knows becomes a task by itself.
 */
import { KEPT, QUIET, shelf } from '../extras/keep';
import { DUE, readTasks, saveTasks, stamp, taskShelf, type Task } from '../extras/tasks';
import { dropFile, fileIds } from './files';
import { school } from './school';
import { canon, sameSubject } from './subjects';

export type Photo = { id: string; name: string; at: number };
/**
 * needs: what he has to see for it; '' nothing, undefined not looked at yet. saved: where the solution lies.
 * said: what WebUntis said last, so that only its own changes are taken over.
 */
export type Work = { id: string; needs?: string; photos: Photo[]; solution?: string; solvedAt?: number; saved?: string; said?: string; edited?: number };
export const homeworkShelf = shelf<Work>('ultron.phone.homework', (w) => Array.isArray(w.photos));

export const workOf = (id: string): Work => homeworkShelf.read().find((w) => w.id === id) ?? { id, photos: [] };
/** false: no room for it. */
export function setWork(id: string, patch: Partial<Work>): boolean {
  const rest = homeworkShelf.read().filter((w) => w.id !== id);
  return homeworkShelf.save([...rest, { ...workOf(id), ...patch }]);
}

const LONGEST = 1500; // characters: some teachers write a lot
const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s\-–•*.,:;]+|[\s,;:]+$/g, '').slice(0, LONGEST);
const same = (a: string, b: string) => a.toLocaleLowerCase('de') === b.toLocaleLowerCase('de');

export const homeworkList = (): Task[] => readTasks().filter((t) => t.subject);
/** The open ones of a subject ('' for all), the most urgent first. */
export const openHomework = (subject = ''): Task[] =>
  homeworkList().filter((t) => !t.done && (!subject || sameSubject(t.subject!, subject))).sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.at - b.at);

/** The task, also when it was on the list already. null: no room for it. */
export function addHomework(h: { subject: string; text: string; due?: string }, now = Date.now()): { task: Task; fresh: boolean } | null {
  const text = tidy(h.text);
  const subject = canon(tidy(h.subject).slice(0, 40)) || 'Schule';
  const due = h.due && DUE.test(h.due) ? h.due : undefined;
  const list = readTasks();
  const old = list.find((t) => !t.done && t.subject && same(t.text, text) && sameSubject(t.subject, subject));
  if (old) {
    if (due && due !== old.due && !saveTasks(list.map((t) => (t.id === old.id ? { ...t, due } : t)))) return null;
    return { task: { ...old, ...(due && { due }) }, fresh: false };
  }
  const task: Task = { id: crypto.randomUUID(), text: text[0].toLocaleUpperCase('de') + text.slice(1), at: now, subject, ...(due && { due }) };
  return saveTasks([...list, task]) ? { task, fresh: true } : null;
}

// ----------------------------------------------------------------- WebUntis
/**
 * New homework becomes a task, and a change of the teacher is taken over. What you did stays: a task you deleted
 * never comes back, one you ticked stays ticked, and a day you chose yourself stays until the teacher changes his.
 * Saved quietly: the other device may take over the same later, and must not undo what you ticked or deleted here.
 */
export function takeOver(now = new Date()): boolean {
  const all = school()?.homework ?? [];
  if (!all.length) return true;
  const today = stamp(now, false);
  const rows = new Map(taskShelf.rows().map((r) => [r.id, r]));
  const works = new Map(homeworkShelf.read().map((w) => [w.id, w]));
  let tasks = readTasks();
  let changed = false, noted = false;
  for (const h of all) {
    const id = `untis-${h.id}`;
    const text = tidy(h.text) || 'Hausaufgabe';
    const subject = canon(h.subject) || 'Schule';
    const said = JSON.stringify([text, h.due, h.subject, h.done]);
    const note = () => (works.set(id, { ...(works.get(id) ?? { id, photos: [] }), said }), (noted = true));
    let i = tasks.findIndex((t) => t.untis === h.id && t.id !== id);
    if (i < 0) i = tasks.findIndex((t) => t.id === id);
    else if (tasks.some((t) => t.id === id)) {
      // the other device wrote it down as well, before it knew yours
      const twin = tasks.find((t) => t.id === id)!, mine = tasks[i].id;
      tasks = tasks.filter((t) => t !== twin).map((t) => (t.id === mine && twin.done && !t.done ? { ...t, done: twin.done } : t));
      i = tasks.findIndex((t) => t.id === mine);
      changed = true;
    }
    if (i < 0) {
      // deleted, ticked there, or over
      if (rows.has(id) || works.get(id)?.said || h.done || h.due < today) continue;
      // On your list already in your own words: that one is it. The same again for another day is a new one.
      const own = tasks.findIndex((t) => !t.done && !t.untis && t.subject && same(t.text, text) && sameSubject(t.subject, subject) && (!t.due || t.due.slice(0, 10) === h.due));
      if (own >= 0) {
        tasks[own] = { ...tasks[own], untis: h.id, ...(!tasks[own].due && DUE.test(h.due) && { due: h.due }) };
        changed = true;
        note();
        continue;
      }
      tasks.push({ id, text, at: now.getTime(), subject, untis: h.id, ...(DUE.test(h.due) && { due: h.due }) });
      changed = true;
      note();
      continue;
    }
    const before = works.get(id)?.said;
    if (before && before !== said) {
      const [wasText, wasDue, wasSubject, wasDone] = JSON.parse(before) as [string, string, string, boolean];
      const t = { ...tasks[i] };
      if (wasText !== text) t.text = text;
      if (wasDue !== h.due && DUE.test(h.due)) t.due = h.due;
      if (wasSubject !== h.subject) t.subject = subject;
      if (!wasDone && h.done) t.done ??= now.getTime();
      tasks[i] = t;
      changed = true;
    } else if (tasks[i].subject === h.subject && subject !== h.subject) {
      tasks[i] = { ...tasks[i], subject }; // the timetable came later and knows the full name
      changed = true;
    }
    if (before !== said) note();
  }
  // First the tasks: a note without its task would only be too much, the other way round a change would be lost.
  return (!changed || saveTasks(tasks, QUIET)) && (!noted || homeworkShelf.save([...works.values()]));
}

// ------------------------------------------------------------------ tidying up
/** What belongs to a task goes with it, however it was deleted. Not when the list merely can't be read. */
export async function dropGone(): Promise<void> {
  const gone = new Set(taskShelf.rows().filter((r) => 'gone' in r).map((r) => r.id));
  const works = homeworkShelf.read();
  const left = works.filter((w) => gone.has(w.id));
  if (!left.length) return;
  homeworkShelf.save(works.filter((w) => !gone.has(w.id)));
  await Promise.all(left.flatMap((w) => w.photos.map((p) => dropFile(p.id).catch(() => undefined))));
}
/** Photos nobody knows any more: the app was closed in the middle of something. */
async function dropLost(): Promise<void> {
  const ids = await fileIds();
  await new Promise((r) => setTimeout(r, 5000)); // one that is just being added gets its place first
  const known = new Set(homeworkShelf.read().flatMap((w) => w.photos.map((p) => p.id)));
  if (homeworkShelf.rows().length) await Promise.all(ids.filter((id) => !known.has(id)).map(dropFile));
}

/** Runs while the app does. Returns how to stop. */
export function watchHomework(): () => void {
  let busy = false;
  const look = () => {
    if (busy) return; // our own saving tells everybody, us too
    busy = true;
    try {
      takeOver();
      void dropGone().catch(() => undefined);
    } catch { /* something unreadable: the list stays as it is */ } finally {
      busy = false;
    }
  };
  look();
  void dropLost().catch(() => undefined);
  window.addEventListener(KEPT, look);
  return () => window.removeEventListener(KEPT, look);
}
