/** Your subjects, as the timetable names them, and how people say them. */
import { stamp } from '../extras/tasks';
import { isOf, sameSubject, title as nameOf } from './plan';
import { school, type Lesson } from './school';

export { sameSubject };
const same = (a: string, b: string) => a.toLocaleLowerCase('de') === b.toLocaleLowerCase('de');

/** One line is one subject, whatever it is called. */
const KINDS = [
  'mathe(?:matik)?', 'deutsch', 'englisch', 'franz(?:ösisch)?', 'latein(?:isch)?', 'spanisch', 'italienisch', 'russisch', 'griechisch|altgriechisch', 'türkisch', 'chinesisch',
  'bio(?:logie)?', 'chemie', 'physik', 'info(?:rmatik)?', 'geo(?:gra(?:ph|f)ie)?|erdkunde', 'geschichte', 'politik(?:wissenschaft(?:en)?)?|powi|sowi|sozialwissenschaft(?:en)?|sozialkunde|gemeinschaftskunde|gesellschaftslehre',
  'philo(?:sophie)?', 'ethik|werte und normen', '(?:evangelische |katholische |ev\\.? |kath\\.? )?reli(?:gion(?:slehre)?)?', 'kunst', 'musik', 'sport', 'wirtschaft(?:slehre)?|wipo|bwl|vwl', 'recht(?:skunde)?', 'pädagogik|päda|erziehungswissenschaft(?:en)?',
  'psycho(?:logie)?', 'darstellendes spiel|theater', 'technik', 'astronomie', 'seminarkurs|seminarfach',
];
const COURSE = String.raw`(?:[ -]?(?:lk|gk|leistungskurs|grundkurs|kurs))?`;
const whole = KINDS.map((k) => new RegExp(`^(?:${k})${COURSE}$`, 'iu'));

const names = () => [...new Set((school()?.lessons ?? []).map(nameOf).filter(Boolean))];

/** "M" or "Mathe" as the timetable writes it out: "Mathematik". What it doesn't know stays as it is. */
export function canon(name: string): string {
  const n = name.trim();
  const lessons = school()?.lessons ?? [];
  const exact = lessons.find((l) => same(nameOf(l), n)) ?? lessons.find((l) => same(l.subject, n));
  if (exact) return nameOf(exact);
  if (!n) return n;
  // of "Mathematik" and "Mathematik Vertiefung" the plain one
  return [...new Set(lessons.filter((l) => l.subject && isOf(l, n)).map(nameOf))].sort((a, b) => a.length - b.length)[0]
    ?? (whole.some((k) => k.test(n)) ? n[0].toLocaleUpperCase('de') + n.slice(1) : n);
}
export const isSubject = (name: string): boolean => {
  const n = name.trim();
  return whole.some((k) => k.test(n)) || (school()?.lessons ?? []).some((l) => same(nameOf(l), n) || l.subject === n);
};

/** Everything on your timetable, from A to Z. */
export const subjectNames = (): string[] => [...new Set([...names(), ...(school()?.homework ?? []).map((h) => canon(h.subject))])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'de'));

const AFTER = 15 * 60_000;
export const at = (l: Lesson, time: 'from' | 'to'): Date => new Date(`${l.date}T${l[time]}`);
/** The lesson that is on, or was until a quarter of an hour ago. '' in the break before, and when it is cancelled. */
export function subjectNow(now: Date): string {
  const today = stamp(now, false);
  const on = (school()?.lessons ?? [])
    .filter((l) => l.date === today && l.kind !== 'cancelled' && at(l, 'from') <= now && now.getTime() <= at(l, 'to').getTime() + AFTER)
    .sort((a, b) => b.from.localeCompare(a.from))[0];
  return on ? nameOf(on) : '';
}

/** The day of the next lesson that takes place, "2027-01-08". '' when the timetable has none. Not today, once you had it today. */
export function nextDay(subject: string, now = new Date()): string {
  const today = stamp(now, false);
  const mine = (school()?.lessons ?? []).filter((l) => l.kind !== 'cancelled' && l.date >= today && isOf(l, subject));
  const had = mine.some((l) => l.date === today && at(l, 'from') <= now);
  return mine.filter((l) => l.date > today || (!had && at(l, 'from') > now)).map((l) => l.date).sort()[0] ?? '';
}
