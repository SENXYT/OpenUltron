/** Your grades, kept as points (15 is a 1+, 0 a 6), and what they add up to. On your devices only. */
import { shelf } from '../extras/keep';
import { fullName, sameSubject } from './plan';

export type Kind = 'written' | 'oral' | 'other';
export const KINDS: Record<Kind, string> = { written: 'Klausur', oral: 'Mündlich', other: 'Test oder Referat' };
/** day: "2027-01-08". text: what it was about. */
export type Grade = { id: string; subject: string; points: number; kind: Kind; day: string; text?: string; edited?: number };
export const gradeShelf = shelf<Grade>('ultron.phone.grades', (g) =>
  typeof g.subject === 'string' && !!g.subject && Number.isInteger(g.points) && (g.points as number) >= 0 && (g.points as number) <= 15 && typeof g.kind === 'string' && g.kind in KINDS && typeof g.day === 'string');
/** advanced: counts twice for the Abitur (Leistungskurs). written: how much the exams count, in percent. */
export type Course = { id: string; advanced?: boolean; written?: number; edited?: number };
export const courseShelf = shelf<Course>('ultron.phone.courses', (c) => c.written === undefined || (typeof c.written === 'number' && c.written >= 0 && c.written <= 100));

/** 12: "2+", 0: "6" */
export const asGrade = (points: number): string => (points < 1 ? '6' : `${6 - Math.ceil(points / 3)}${['-', '', '+'][(points - 1) % 3]}`);
/** "2+": 12. A 6 has no plus or minus. */
export const asPoints = (grade: number, sign: string): number => (grade === 6 ? 0 : 17 - 3 * grade + (sign === '+' ? 1 : sign === '-' ? -1 : 0));
export const sayGrade = (points: number): string => asGrade(points).replace('+', ' plus').replace('-', ' minus');
export const number = (x: number, digits = 1): string => x.toFixed(digits).replace('.', ',');

const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
export type Standing = { subject: string; grades: Grade[]; points: number; advanced: boolean; written: number };
/** Each subject with its average: the exams for their share, everything else for the rest. */
export function standings(grades = gradeShelf.read(), courses = courseShelf.read()): Standing[] {
  const groups: { subject: string; grades: Grade[] }[] = [];
  for (const g of grades) {
    const there = groups.find((x) => sameSubject(x.subject, g.subject));
    if (there) there.grades.push(g);
    else groups.push({ subject: g.subject, grades: [g] });
  }
  return groups.map(({ subject, grades: all }) => {
    const c = courseOf(subject, courses);
    const written = c?.written ?? 50;
    const [w, o] = [all.filter((g) => g.kind === 'written'), all.filter((g) => g.kind !== 'written')].map((l) => l.map((g) => g.points));
    const points = !w.length ? mean(o) : !o.length ? mean(w) : (mean(w) * written + mean(o) * (100 - written)) / 100;
    return { subject: fullName(subject), grades: all.sort((a, b) => (a.day < b.day ? 1 : -1)), points, advanced: !!c?.advanced, written };
  }).sort((a, b) => a.subject.localeCompare(b.subject, 'de'));
}
export const courseOf = (subject: string, courses = courseShelf.read()): Course | undefined => courses.find((c) => sameSubject(c.id, subject));
export function setCourse(subject: string, change: Partial<Course>): boolean {
  const all = courseShelf.read();
  const old = courseOf(subject, all);
  return courseShelf.save([...all.filter((c) => c !== old), { ...old, ...change, id: old?.id ?? subject }]);
}

/** All subjects together: points on average as they would stand in the report, and the same as a grade from 1 to 6. */
export function average(all = standings()): { points: number; grade: number } | null {
  if (!all.length) return null;
  const points = mean(all.map((s) => Math.round(s.points)));
  return { points, grade: (17 - points) / 3 };
}
/**
 * The Abitur if everything goes on like this. The first part (at most 600 points) counts an advanced course twice; the exams
 * (at most 300) are taken to be just as good. An estimate: which courses count is different in every state.
 */
export function abitur(all = standings()): { points: number; grade: number | null } | null {
  if (!all.length) return null;
  const weight = (s: Standing) => (s.advanced ? 2 : 1);
  const avg = all.reduce((sum, s) => sum + Math.round(s.points) * weight(s), 0) / all.reduce((sum, s) => sum + weight(s), 0);
  const points = Math.round(avg * 40) + Math.round(avg * 20);
  return { points, grade: points < 300 ? null : Math.max(1, Math.floor((17 / 3 - points / 180) * 10 + 1e-9) / 10) };
}

export function addGrade(g: Omit<Grade, 'id'>): Grade | null {
  const next = { ...g, id: crypto.randomUUID() };
  return gradeShelf.save([...gradeShelf.read(), next]) ? next : null;
}
