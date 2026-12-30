/** What tomorrow needs: the subjects to pack for, the things you always need for one, and the homework still open. */
import { comingExams, dateOf, fullName, isSubject, lessonsOn, merged, openHomework, sameSubject, takesPlace, title } from '../school/plan';
import { shelf } from './keep';
import { openTasks, stamp } from './tasks';
import { bare, type Answer, type Extra } from './types';
import { day0, DAYS, sayClock } from './when';

/** id: the subject. */
export type Things = { id: string; things: string[]; edited?: number };
export const thingShelf = shelf<Things>('ultron.phone.bag', (t) => Array.isArray(t.things) && t.things.every((x) => typeof x === 'string'));
const and = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} und ${l[l.length - 1]}`);
const own = (said: string): Answer => ({ said, own: true });

/** Of tomorrow, or of the next day with lessons. null: no timetable, or none in the next days. */
export function nextSchoolDay(now = new Date(), least = 1): Date | null {
  for (let i = least; i <= 14; i++) {
    const d = day0(now, i);
    if (lessonsOn(d).some(takesPlace)) return d;
  }
  return null;
}
const HAVE: [subject: string, things: string[]][] = [['Sport', ['Sportsachen']]];
export function thingsFor(subject: string): string[] {
  const mine = thingShelf.read().find((t) => sameSubject(t.id, subject));
  return mine ? mine.things : HAVE.find(([s]) => sameSubject(s, subject))?.[1] ?? [];
}

/** "Mathe: S. 42" for everything due on that day that isn't done: from the list and from WebUntis, each once. */
export function openFor(day: Date): string[] {
  const date = stamp(day, false);
  const list = openTasks().filter((t) => t.due?.slice(0, 10) === date);
  const untis = openHomework().filter((h) => h.due === date && !list.some((t) => t.untis === h.id));
  return [...list.map((t) => (t.subject ? `${t.subject}: ${t.text}` : t.text)), ...untis.map((h) => `${fullName(h.subject)}: ${h.text}`)].map((s) => s.replace(/\s+/g, ' ').trim().slice(0, 90));
}

/** For the evening check and "Was muss ich einpacken?". '' when nothing is known of that day. */
export function sayBag(day: Date, now = new Date()): string {
  const lessons = merged(lessonsOn(day)).filter(takesPlace);
  const open = openFor(day);
  const n = Math.round((day0(day).getTime() - day0(now).getTime()) / 86_400_000);
  const name = n === 0 ? 'heute' : n === 1 ? 'morgen' : DAYS[day.getDay()];
  const out: string[] = [];
  if (lessons.length) {
    const names = [...new Set(lessons.map(title))];
    out.push(`Pack für ${name} ein: ${and(names)}.`);
    const extra = [...new Set(names.flatMap(thingsFor))];
    if (extra.length) out.push(`Denk an ${and(extra)}.`);
    out.push(`Los geht es um ${sayClock(dateOf(lessons[0].date, lessons[0].from))}${lessons[0].room ? ` in ${lessons[0].room}` : ''}.`);
  }
  const tests = comingExams(now).filter((e) => e.date === stamp(day, false));
  if (tests.length) out.push(`Du schreibst ${and(tests.map((e) => fullName(e.subject)))}.`);
  if (open.length) out.push(`Noch nicht gemacht: ${open.slice(0, 5).join('. ')}${open.length > 5 ? '. Und mehr' : ''}.`);
  return out.join(' ');
}

const ASK = /^(?:was (?:muss|soll|brauche?|kommt|gehört|packe?) (?:ich )?(?:(?:alles|denn|noch|heute|jetzt) )*(?:(?:für )?(morgen|heute|montag|dienstag|mittwoch|donnerstag|freitag) )?(?:(?:alles|noch|(?:für|in) (?:die|der) (?:schule|tasche)|in (?:die|meine|den|meinen) (?:tasche|schultasche|rucksack|ranzen)) ?)*(?:(?:ein)?packen|mitnehmen|mitbringen|mit|dabei ?haben|ein|in (?:die|meine|den|meinen) (?:tasche|schultasche|rucksack|ranzen))|(?:tasche|rucksack|schultasche|ranzen) packen|(?:hilf mir (?:beim|die) )(?:tasche )?packen)(?: (?:für )?(morgen|heute|montag|dienstag|mittwoch|donnerstag|freitag))?$/iu;
const ALWAYS = /^(?:(?:für|in) (.+?) (?:brauche|brauch) ich (?:(?:auch|noch) )*immer (?:(?:auch|noch) )*(?:(?:meine?n?|den|die|das|eine?n?) )?(.+)|ich (?:brauche|brauch) (?:für|in) (.+?) (?:(?:auch|noch) )*immer (?:(?:auch|noch) )*(?:(?:meine?n?|den|die|das|eine?n?) )?(.+))$/iu;
const NEVER = /^(?:für|in) (.+?) (?:brauche|brauch) ich (?:nichts|gar nichts)(?: (?:besonderes|extra|mehr))?$/iu;

export const bag: Extra = {
  hears: (said) => {
    const s = bare(said);
    const m = s.match(ALWAYS) ?? s.match(NEVER);
    return ASK.test(s) || (!!m && isSubject(m[1] ?? m[3]));
  },
  async answer(said) {
    const s = bare(said);
    const never = s.match(NEVER);
    const m = never ?? s.match(ALWAYS);
    if (m) {
      const subject = fullName(m[1] ?? m[3]);
      const all = thingShelf.read();
      const old = all.find((t) => sameSubject(t.id, subject));
      const fresh = never ? [] : [...new Set([...thingsFor(subject), ...(m[2] ?? m[4]).split(/\s*,\s*| und (?:(?:meine?n?|den|die|das|eine?n?) )?/u).map((x) => x.trim().slice(0, 40)).filter(Boolean)])].slice(0, 10);
      if (!thingShelf.save([...all.filter((t) => t !== old), { id: old?.id ?? subject, things: fresh }])) return own('Das konnte ich nicht speichern, der Speicher ist voll.');
      return own(fresh.length ? `Okay. Für ${subject} erinnere ich dich immer an ${and(fresh)}.` : `Okay, für ${subject} nichts Besonderes.`);
    }
    const a = s.match(ASK);
    if (!a) return null;
    const word = (a[1] ?? a[2] ?? '').toLowerCase();
    const now = new Date();
    let day: Date | null;
    if (word === 'heute') day = day0(now);
    else if (word === 'morgen') day = day0(now, 1);
    else if (word) day = day0(now, ((DAYS.findIndex((d) => d.toLowerCase() === word) - now.getDay() + 6) % 7) + 1);
    // Said in the morning at home, "today" is meant.
    else day = now.getHours() < 9 && lessonsOn(now).some(takesPlace) ? day0(now) : nextSchoolDay(now) ?? day0(now, 1);
    const text = sayBag(day, now);
    if (text) return own(text);
    return own(lessonsOn(day).length ? 'An dem Tag fällt alles aus. Du musst nichts einpacken.' : 'Für den Tag kenne ich keinen Unterricht. Deinen Stundenplan bekomme ich, wenn du dich in den Einstellungen bei WebUntis anmeldest.');
  },
};
