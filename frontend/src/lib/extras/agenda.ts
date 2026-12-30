/**
 * Ultron's own calendar: what you told him, in localStorage. items() puts everything with a date next to it: the Android
 * calendar (only read), your timetable and exams, and tasks that are due. All times are on your clock, as text.
 */
import { invoke } from '@tauri-apps/api/core';
import { onNativePhone } from '../phone';
import { merged } from '../school/plan';
import { school } from '../school/school';
import { shelf, type Shelf } from './keep';
import { DUE, readTasks, stamp } from './tasks';
import { day0 } from './when';

export type Repeat = { every: 'day' | 'week' | 'month' | 'year'; step: number; until?: string /* "2027-06-30", inclusive */ };
/** start/end: "2027-01-08T15:00", all day "2027-01-08" (end is then inclusive). Never milliseconds: summer time! */
export type Entry = { id: string; title: string; start: string; end?: string; place?: string; repeat?: Repeat; skip?: string[] /* days left out */; chosen?: Record<string, number> /* when each of these days was left out, or taken back in */; warn?: number[] /* minutes before */; subject?: string; edited?: number };
export type Item = { kind: 'entry' | 'device' | 'lesson' | 'exam' | 'task'; id: string; title: string; start: number; end: number; allDay: boolean; place?: string; note?: string; off?: boolean /* the lesson is cancelled */; done?: boolean /* a ticked task */; day: string /* this occurrence */ };
export type Event = { id: string; title: string; start: number; end: number; allDay: boolean; place?: string; calendar?: string };

const HOUR = 3_600_000;
const EVERY = ['day', 'week', 'month', 'year'];

/** null for anything that is no real day or time. */
export function parse(s: unknown): Date | null {
  if (typeof s !== 'string' || !DUE.test(s)) return null;
  const [y, m, d, h = 0, mi = 0] = s.split(/[-T:]/).map(Number);
  const x = new Date(y, m - 1, d, h, mi);
  return x.getMonth() === m - 1 && x.getDate() === d ? x : null;
}
/** Calendar days from a to b; rounded, a day may have 23 hours. */
export const daysBetween = (a: Date, b: Date): number => Math.round((day0(b).getTime() - day0(a).getTime()) / 86_400_000);

/** Two devices may each have left out another day of a series: for every day the later choice counts. */
function joined(a: Entry, b: Entry): Entry {
  if (!a.repeat || !b.repeat || a.start.slice(0, 10) !== b.start.slice(0, 10)) return a; // a moved series has other days
  const skip: string[] = [], chosen: Record<string, number> = {};
  for (const day of new Set([a, b].flatMap((e) => [...(e.skip ?? []), ...Object.keys(e.chosen ?? {})])).values()) {
    const [x, y] = [a.chosen?.[day] ?? 0, b.chosen?.[day] ?? 0];
    if (x || y) chosen[day] = Math.max(x, y);
    if ((x === y ? a.skip?.includes(day) || b.skip?.includes(day) : (x > y ? a : b).skip?.includes(day))) skip.push(day);
  }
  return { ...a, skip: skip.length ? skip.sort() : a.skip && [], chosen: Object.keys(chosen).length ? chosen : undefined };
}
const kept = shelf<Entry>('ultron.phone.agenda', (e) =>
  typeof e.title === 'string' && !!parse(e.start) && (!e.repeat || EVERY.includes((e.repeat as Repeat).every)) && (!e.skip || Array.isArray(e.skip)), joined);
export const agenda: Shelf<Entry> = {
  ...kept,
  save(list, now = Date.now()) {
    const before = new Map(kept.read().map((e) => [e.id, e]));
    return kept.save(list.map((e) => {
      const old = before.get(e.id);
      if (!e.repeat || old?.start.slice(0, 10) !== e.start.slice(0, 10)) return e.chosen ? { ...e, chosen: undefined } : e;
      const days = [...new Set([...(old.skip ?? []), ...(e.skip ?? [])])].filter((d) => !old.skip?.includes(d) !== !e.skip?.includes(d));
      return { ...e, chosen: days.length ? { ...old.chosen, ...Object.fromEntries(days.map((d) => [d, now])) } : old.chosen };
    }), now);
  },
};

export type Occurrence = { day: string; start: Date; end: Date };
/** When the entry happens between from and to. A 31st in a short month and a 29.2. are left out, not moved. */
export function occurrences(e: Entry, from: Date, to: Date): Occurrence[] {
  const first = parse(e.start);
  if (!first) return [];
  const allDay = !e.start.includes('T');
  const last = parse(e.end);
  const span = last ? Math.max(0, daysBetween(first, last)) : 0;
  const out: Occurrence[] = [];
  const put = (d: Date) => {
    const day = stamp(d, false);
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), first.getHours(), first.getMinutes());
    let end = allDay ? day0(d, span + 1)
      : last ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + span, last.getHours(), last.getMinutes()) : new Date(start.getTime() + HOUR);
    if (end <= start) end = new Date(start.getTime() + HOUR);
    if (end > from && start < to && !e.skip?.includes(day)) out.push({ day, start, end });
  };
  const r = e.repeat;
  if (!r) return put(first), out;
  const step = Math.max(1, Math.floor(r.step) || 1);
  const [y, m, d] = [first.getFullYear(), first.getMonth(), first.getDate()];
  // Jump close to "from"; the longest month and year, so never too far.
  const period = step * { day: 1, week: 7, month: 31, year: 366 }[r.every];
  const skipped = Math.max(0, Math.floor((daysBetween(first, from) - span - 1) / period));
  for (let i = skipped; i < skipped + 5000; i++) {
    const n = i * step;
    const date = r.every === 'day' ? new Date(y, m, d + n) : r.every === 'week' ? new Date(y, m, d + 7 * n)
      : r.every === 'month' ? new Date(y, m + n, d) : new Date(y + n, m, d);
    const short = (r.every === 'month' || r.every === 'year') && date.getDate() !== d;
    const floor = short ? day0(date, -date.getDate()) : date;
    if (floor >= to || (r.until && stamp(floor, false) > r.until)) break;
    if (!short) put(date);
  }
  return out;
}

// ------------------------------------------------------------------- changing
export type Scope = 'one' | 'all';
/** The entry goes, or only its occurrence on that day. */
export function removeEntry(id: string, day: string, scope: Scope): boolean {
  return agenda.save(agenda.read().flatMap((e) => (e.id !== id ? [e] : scope === 'one' && e.repeat ? [{ ...e, skip: [...(e.skip ?? []), day] }] : [])));
}
/** next: how the occurrence on *day* shall look. 'one' of a series becomes an entry of its own. */
export function changeEntry(id: string, day: string, next: Omit<Entry, 'id'>, scope: Scope): boolean {
  return agenda.save(agenda.read().flatMap((e) => {
    if (e.id !== id) return [e];
    if (!e.repeat) return [{ ...next, id }];
    if (scope === 'one') return [{ ...e, skip: [...(e.skip ?? []), day] }, { ...next, id: crypto.randomUUID(), repeat: undefined, skip: undefined }];
    return [{ ...moved(e, day, next), id }];
  }));
}
/** The whole series: it keeps where it began, shifted as far as this occurrence was. */
function moved(e: Entry, day: string, next: Omit<Entry, 'id'>): Omit<Entry, 'id'> {
  const to = parse(next.start)!, was = parse(e.start)!;
  const shift = daysBetween(parse(day) ?? to, to);
  let date = day0(was);
  if (shift) {
    const every = next.repeat?.every ?? e.repeat!.every;
    if (every === 'day' || every === 'week') date = day0(was, shift);
    else
      for (let i = 0; i < 8; i++) {
        const x = every === 'month' ? new Date(was.getFullYear(), was.getMonth() + i, to.getDate()) : new Date(was.getFullYear() + i, to.getMonth(), to.getDate());
        if (x.getDate() === to.getDate()) { date = x; break; }
      }
  }
  const at = (d: Date, clock: Date, timed: boolean) => stamp(new Date(d.getFullYear(), d.getMonth(), d.getDate(), clock.getHours(), clock.getMinutes()), timed);
  const end = parse(next.end);
  return {
    ...next,
    start: at(date, to, next.start.includes('T')),
    end: end ? at(day0(date, daysBetween(to, end)), end, next.end!.includes('T')) : undefined,
    skip: shift ? undefined : e.skip,
  };
}

// ------------------------------------------------------------------- the Android calendar, read only
/** What lies between, earliest first. It never asks for the permission itself. */
export async function events(from: Date, to: Date): Promise<Event[] | 'ask' | 'none'> {
  if (!onNativePhone()) return 'none';
  try {
    const r = await invoke<{ state: string; events?: Event[] }>('plugin:ultroncalendar|events', { from: from.getTime(), to: to.getTime() });
    if (r.state === 'ask') return 'ask';
    return r.state === 'ready' ? [...(r.events ?? [])].sort((a, b) => a.start - b.start) : 'none';
  } catch {
    return 'none';
  }
}

// ------------------------------------------------------------------- all of it
export type Only = { device?: boolean; lessons?: boolean; exams?: boolean; tasks?: boolean; done?: boolean /* ticked tasks too */ };
const same = (title: string, start: number, allDay: boolean) => `${title.trim().toLowerCase()}|${allDay ? stamp(new Date(start), false) : start}`;

/** Everything between from and to, earliest first. */
export async function items(from: Date, to: Date, o: Only = {}): Promise<Item[]> {
  const out: Item[] = [];
  const add = (x: Item) => void (x.end > from.getTime() && x.start < to.getTime() && out.push(x));
  for (const e of agenda.read())
    for (const c of occurrences(e, from, to))
      add({ kind: 'entry', id: e.id, title: e.title, start: c.start.getTime(), end: c.end.getTime(), allDay: !e.start.includes('T'), place: e.place, note: e.subject, day: c.day });
  if (o.device !== false) {
    const have = new Set(out.map((x) => same(x.title, x.start, x.allDay)));
    const there = await events(from, to);
    for (const e of Array.isArray(there) ? there : [])
      if (!have.has(same(e.title, e.start, e.allDay)))
        out.push({ kind: 'device', id: e.id, title: e.title, start: e.start, end: e.end, allDay: e.allDay, place: e.place, note: e.calendar, day: stamp(new Date(e.start), false) });
  }
  const s = school();
  if (s && o.lessons !== false)
    for (const l of merged(s.lessons)) {
      const start = parse(`${l.date}T${l.from}`), end = parse(`${l.date}T${l.to}`);
      if (!start || !end) continue;
      const note = [l.kind === 'substitute' ? 'Vertretung' : l.kind === 'changed' ? 'Geändert' : '', l.info].filter(Boolean).join(': ');
      add({ kind: 'lesson', id: `lesson:${l.date}:${l.from}:${l.subject}`, title: l.name || l.subject, start: start.getTime(), end: end.getTime(), allDay: false, place: l.room, note, off: l.kind === 'cancelled', day: l.date });
    }
  if (s && o.exams !== false)
    for (const x of s.exams) {
      const timed = parse(`${x.date}T${x.from}`), start = timed ?? parse(x.date);
      if (!start) continue;
      const end = timed ? new Date(start.getTime() + 1.5 * HOUR) : day0(start, 1);
      add({ kind: 'exam', id: `exam:${x.id}`, title: `Klausur ${x.subject}`.trim(), start: start.getTime(), end: end.getTime(), allDay: !timed, note: [x.name, x.text].filter(Boolean).join(': '), day: x.date });
    }
  if (o.tasks !== false)
    for (const t of readTasks()) {
      const start = parse(t.due);
      if (!start || (t.done && !o.done)) continue;
      const allDay = !t.due!.includes('T');
      const end = allDay ? day0(start, 1) : new Date(start.getTime() + HOUR / 2);
      add({ kind: 'task', id: t.id, title: t.text, start: start.getTime(), end: end.getTime(), allDay, note: t.subject, done: !!t.done, day: t.due!.slice(0, 10) });
    }
  return out.sort((a, b) => a.start - b.start || Number(b.allDay) - Number(a.allDay) || a.title.localeCompare(b.title, 'de'));
}
