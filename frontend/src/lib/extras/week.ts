/** The look back at the week, on Sundays and whenever you ask. No AI is involved. */
import { gradeShelf, sayGrade } from '../school/grades';
import { comingExams, fullName } from '../school/plan';
import { school } from '../school/school';
import { items } from './agenda';
import { studyShelf } from './focus';
import { openTasks, readTasks, stamp } from './tasks';
import { bare, type Extra } from './types';
import { day0, DAYS, sayClock } from './when';

const KEY = 'ultron.phone.week';
export const weekOn = (): boolean => localStorage.getItem(KEY) !== 'off';
export const setWeek = (on: boolean): void => localStorage.setItem(KEY, on ? 'on' : 'off');
export const HOUR = 18; // on Sunday

const and = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} und ${l[l.length - 1]}`);
const long = (m: number) => {
  const [h, r] = [Math.floor(m / 60), m % 60];
  return [h && (h === 1 ? 'eine Stunde' : `${h} Stunden`), r && (r === 1 ? 'eine Minute' : `${r} Minuten`)].filter(Boolean).join(' und ');
};
const dayName = (date: string) => DAYS[new Date(`${date}T00:00`).getDay()];

/** This week from Monday on, and the one to come. Before Wednesday you mean the last one. */
export async function sayWeek(now = new Date()): Promise<string> {
  const back = (now.getDay() + 6) % 7;
  const start = day0(now, -back - (back < 2 ? 7 : 0));
  const end = day0(start, 7);
  const [from, to] = [stamp(start, false), stamp(end, false)];
  const within = (d: string) => d >= from && d < to;
  const out: string[] = [];

  const done = readTasks().filter((t) => t.done && t.done >= start.getTime() && t.done < end.getTime()).length;
  if (done) out.push(`Du hast ${done === 1 ? 'eine Aufgabe' : `${done} Aufgaben`} erledigt.`);
  const learned = studyShelf.read().filter((s) => within(s.day)).reduce((a, s) => a + s.minutes, 0);
  if (learned) out.push(`Gelernt hast du ${long(learned)}.`);
  const grades = gradeShelf.read().filter((g) => within(g.day));
  if (grades.length) out.push(`Neue Noten: ${and(grades.slice(0, 5).map((g) => `${g.subject} ${sayGrade(g.points)}`))}.`);
  const off = (school()?.lessons ?? []).filter((l) => l.kind === 'cancelled' && within(l.date)).length;
  if (off) out.push(off === 1 ? 'Eine Stunde ist ausgefallen.' : `${off} Stunden sind ausgefallen.`);
  const first = out.length ? `Deine Woche. ${out.join(' ')}` : 'In dieser Woche habe ich nichts, was du abgehakt oder gelernt hast.';

  // What comes: from now on, to the end of the week after.
  const until = day0(end, back < 2 ? 0 : 7);
  const last = stamp(until, false);
  const next: string[] = [];
  const tests = comingExams(now).filter((e) => e.date < last);
  if (tests.length) next.push(`Du schreibst ${and(tests.slice(0, 4).map((e) => `${fullName(e.subject)} am ${dayName(e.date)}`))}.`);
  const dates = (await items(now, until, { lessons: false, exams: false, tasks: false })).filter((x) => x.start >= now.getTime() && !x.id.startsWith('lern:'));
  if (dates.length) next.push(`${dates.length === 1 ? 'Ein Termin' : `${dates.length} Termine`}: ${and(dates.slice(0, 3).map((x) => `${x.title.slice(0, 60)} am ${DAYS[new Date(x.start).getDay()]}${x.allDay ? '' : ` um ${sayClock(new Date(x.start))}`}`))}${dates.length > 3 ? ' und mehr' : ''}.`);
  const open = openTasks();
  const due = open.filter((t) => t.due && t.due.slice(0, 10) < last);
  if (due.length) next.push(`Fällig ${due.length === 1 ? 'ist' : 'sind'}: ${and(due.slice(0, 4).map((t) => (t.subject ? `${t.subject}, ${t.text}` : t.text)))}${due.length > 4 ? ' und mehr' : ''}.`);
  else if (open.length) next.push(`Auf deiner Liste ${open.length === 1 ? 'steht noch eine Sache' : `stehen noch ${open.length} Sachen`}.`);
  return `${first} ${next.length ? `Was kommt: ${next.join(' ')}` : 'Für die nächsten Tage steht nichts an.'}`;
}

const ASK = /^(?:(?:zeige?|mach|starte?|gib) (?:(?:mir|bitte|mal|den|einen|meinen) )*)?(?:wochen(?:rückblick|überblick|bilanz)|rückblick (?:auf (?:die|meine) woche))$|^wie (?:war|lief) (?:(?:denn|so) )*(?:meine|die|diese) (?:letzte )?woche$/iu;
export const week: Extra = {
  hears: (said) => ASK.test(bare(said)),
  answer: async (said) => (ASK.test(bare(said)) ? { said: await sayWeek(), own: true } : null),
};
