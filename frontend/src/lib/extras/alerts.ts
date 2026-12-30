/** The notifications for appointments, tasks and exams: worked out here, rung by Android (Remind.kt), also when Ultron is closed. */
import { invoke } from '@tauri-apps/api/core';
import { isNo, isYes } from '../notices';
import { onNativePhone } from '../phone';
import { fullName, openHomework } from '../school/plan';
import { school } from '../school/school';
import { agenda, occurrences, parse } from './agenda';
import { focusAlerts } from './focus';
import { KEPT } from './keep';
import { readTasks, stamp, type Task } from './tasks';
import type { Extra } from './types';
import { HOUR, weekOn } from './week';
import { day0, DAYS, sayClock } from './when';

export type Alert = { id: string; at: number; title: string; text: string; page: 'calendar' | 'tasks' | 'homework' | 'focus' | 'week' };
const AHEAD = 21; // days
const EVE = 17; // o'clock, the day before
const LAST = 20; // and once more, when homework is still open
const MORNING = 8;
const KEY = 'ultron.phone.alerts';
export const alertsOn = (): boolean => localStorage.getItem(KEY) !== 'off';

const at = (d: Date, days: number, hour: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, hour).getTime();
const named = (t: Task) => (t.subject ? `${t.subject}: ${t.text}` : t.text);
const list = (l: Task[]) => l.map(named).join('\n');

/** Everything to come, earliest first. */
export function alerts(now = new Date()): Alert[] {
  const out: Alert[] = [];
  const end = day0(now, AHEAD);
  for (const e of agenda.read()) {
    if (!e.warn?.length) continue;
    const timed = e.start.includes('T');
    // A warning can be a day before: look a bit further.
    for (const o of occurrences(e, now, day0(end, 8)))
      for (const m of new Set(e.warn)) {
        const start = timed ? o.start : new Date(at(o.start, 0, MORNING));
        const day = daysTo(new Date(start.getTime() - m * 60_000), o.start);
        const when = `${day === 0 ? 'Heute' : day === 1 ? 'Morgen' : o.start.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}${timed ? ` um ${sayClock(o.start)}` : ''}`;
        out.push({ id: `e:${e.id}:${o.day}:${m}`, at: start.getTime() - m * 60_000, title: e.title, text: [when, e.place].filter(Boolean).join(', '), page: 'calendar' });
      }
  }
  // Tasks of one day in one notification each.
  const days = new Map<string, Task[]>();
  for (const t of readTasks()) {
    const due = !t.done && parse(t.due);
    if (!due) continue;
    if (t.due!.includes('T')) {
      const page = t.subject ? 'homework' : 'tasks';
      out.push({ id: `t:${t.id}:60`, at: due.getTime() - 3_600_000, title: named(t), text: `Muss bis ${sayClock(due)} fertig sein.`, page });
    }
    const day = t.due!.slice(0, 10);
    days.set(day, [...(days.get(day) ?? []), t]);
  }
  for (const [day, tasks] of days) {
    const d = parse(day)!;
    const work = tasks.filter((t) => t.subject);
    const page = work.length === tasks.length ? 'homework' : 'tasks';
    const many = tasks.length > 1;
    out.push({ id: `d:${day}:eve`, at: at(d, -1, EVE), title: many ? `${tasks.length} Aufgaben bis morgen` : 'Bis morgen fertig', text: list(tasks), page });
    if (work.length) out.push({ id: `d:${day}:last`, at: at(d, -1, LAST), title: work.length > 1 ? `Noch ${work.length} Hausaufgaben offen` : 'Noch eine Hausaufgabe offen', text: list(work), page: 'homework' });
    const rest = tasks.filter((t) => !t.subject);
    if (rest.length) out.push({ id: `d:${day}:day`, at: at(d, 0, MORNING), title: rest.length > 1 ? `Heute fällig: ${rest.length} Aufgaben` : 'Heute fällig', text: list(rest), page: 'tasks' });
  }
  for (const x of school()?.exams ?? []) {
    const d = parse(x.date);
    if (!d) continue;
    for (const [n, word] of [[7, 'in einer Woche'], [1, 'morgen']] as const)
      out.push({ id: `x:${x.id}:${n}`, at: at(d, -n, EVE), title: `Klausur ${fullName(x.subject)} ${word}`, text: [x.date.split('-').reverse().slice(0, 2).join('.') + '.', x.from && `${x.from} Uhr`, x.name].filter(Boolean).join(', '), page: 'calendar' });
  }
  return out.filter((a) => a.at > now.getTime() && a.at < end.getTime()).sort((a, b) => a.at - b.at).slice(0, 150);
}
/** The look back at the week: the next three Sundays, in case you don't open the app. */
function sundays(now = new Date()): Alert[] {
  return [0, 7, 14, 21].map((n) => day0(now, ((7 - now.getDay()) % 7) + n)).map((d): Alert => ({ id: `w:${stamp(d, false)}`, at: at(d, 0, HOUR), title: 'Deine Woche', text: 'Tippe hier für den Wochenrückblick.', page: 'week' })).filter((a) => a.at > now.getTime());
}
const daysTo = (a: Date, b: Date) => Math.round((day0(b).getTime() - day0(a).getTime()) / 86_400_000);

/** For the widget on the home screen: "Do 8.1. Mathe: S. 42", the most urgent first. */
export function openLines(): string[] {
  const list = [...readTasks().filter((t) => !t.done).map((t) => ({ due: t.due ?? '', text: named(t) })),
    ...openHomework().filter((h) => !readTasks().some((t) => t.untis === h.id)).map((h) => ({ due: h.due, text: `${fullName(h.subject)}: ${h.text}` }))];
  return list.sort((a, b) => ((a.due || '9') < (b.due || '9') ? -1 : 1)).map(({ due, text }) => {
    const d = parse(due);
    return `${d ? `${DAYS[d.getDay()].slice(0, 2)} ${d.getDate()}.${d.getMonth() + 1}. ` : ''}${text.replace(/\s+/g, ' ').trim()}`.slice(0, 120);
  });
}

export type May = { notes: boolean };
export const mayNotify = (): Promise<boolean> => (onNativePhone() ? invoke<May>('plugin:ultronremind|state').then((m) => m.notes, () => true) : Promise.resolve(true));
export const allowNotes = (): Promise<boolean> => invoke<May>('plugin:ultronremind|allow').then((m) => m.notes, () => false);
let sent = '';
/** Hands Android the whole list, if it is a new one. */
export async function plan(): Promise<May | null> {
  if (!onNativePhone()) return null;
  const all = [...focusAlerts(), ...(weekOn() ? sundays() : []), ...(alertsOn() ? alerts() : [])];
  const open = openLines();
  const text = JSON.stringify([all, open]);
  if (text === sent) return null;
  const may = await invoke<May>('plugin:ultronremind|plan', { alerts: all, tasks: open.slice(0, 8), open: open.length }).catch(() => null);
  if (may) sent = text;
  return may;
}
export async function setAlerts(on: boolean): Promise<void> {
  localStorage.setItem(KEY, on ? 'on' : 'off');
  await plan();
}

const ASKED = 'ultron.phone.alerts.asked';
/** Hears nothing. It plans while the app runs, and asks once for the permission, when there is something to remind you of. */
export const alarms: Extra = {
  hears: () => false,
  answer: async () => null,
  listen(h) {
    if (!onNativePhone()) return () => undefined;
    let soon = 0;
    const go = async () => {
      const may = await plan();
      if (!may || may.notes || !alertsOn() || localStorage.getItem(ASKED) || !(alerts().length || focusAlerts().length)) return;
      localStorage.setItem(ASKED, '1');
      h.answer({
        said: 'Damit ich dich an Termine und Aufgaben erinnern kann, muss ich Benachrichtigungen schicken dürfen. Soll ich Android danach fragen?',
        own: true,
        next: async (said) => {
          if (isNo(said)) return { said: 'Okay, dann ohne Erinnerungen. Du kannst es später im Kalender erlauben.', own: true };
          if (!isYes(said)) return null;
          return { said: (await allowNotes()) ? 'Danke, dann erinnere ich dich.' : 'Android hat es nicht erlaubt. Du kannst es später im Kalender erlauben.', own: true };
        },
      });
    };
    const later = () => (clearTimeout(soon), (soon = window.setTimeout(() => void go(), 800)));
    const look = () => void (document.visibilityState === 'visible' && later());
    // Three weeks ahead is enough for a while, but not forever.
    const beat = window.setInterval(later, 6 * 3_600_000);
    window.addEventListener(KEPT, later);
    document.addEventListener('visibilitychange', look);
    later();
    return () => {
      clearTimeout(soon);
      clearInterval(beat);
      window.removeEventListener(KEPT, later);
      document.removeEventListener('visibilitychange', look);
    };
  },
};
