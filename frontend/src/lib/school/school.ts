/** What your school's WebUntis says: timetable, exams, homework. Fetched by untis.ts, kept here for everybody who asks. */
import { KEPT } from '../extras/keep';

/** date: "2027-01-08", from and to: "08:00". subject: as WebUntis shortens it, name: in full. */
export type Lesson = { date: string; from: string; to: string; subject: string; name: string; room: string; kind: 'normal' | 'cancelled' | 'substitute' | 'changed'; info: string };
export type Exam = { id: string; subject: string; date: string; from: string; name: string; text: string };
/** due, given: "2027-01-08". done: ticked in WebUntis. */
export type Homework = { id: string; subject: string; due: string; given: string; text: string; done: boolean };
/** at: when it was fetched. notes: what this school does not give out, in German. */
export type School = { at: number; lessons: Lesson[]; exams: Exam[]; homework: Homework[]; notes: string[] };

export const SCHOOL_KEY = 'ultron.phone.school';
let read: { raw: string; school: School } | null = null;

export function school(): School | null {
  const raw = localStorage.getItem(SCHOOL_KEY);
  if (!raw) return null;
  if (read?.raw === raw) return read.school;
  try {
    const s = JSON.parse(raw) as Partial<School>;
    if (!Array.isArray(s?.lessons)) return null;
    read = { raw, school: { at: s.at ?? 0, lessons: s.lessons, exams: s.exams ?? [], homework: s.homework ?? [], notes: s.notes ?? [] } };
    return read.school;
  } catch {
    return null;
  }
}
/** null: signed out. false: no room for it. */
export function saveSchool(s: School | null): boolean {
  try {
    if (s) localStorage.setItem(SCHOOL_KEY, JSON.stringify(s));
    else localStorage.removeItem(SCHOOL_KEY);
  } catch {
    return false;
  }
  if (typeof window !== 'undefined') window.dispatchEvent?.(new Event(KEPT));
  return true;
}
