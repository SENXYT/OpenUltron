/**
 * Lernplan: spreads the learning for an exam over the days before it, as entries in your calendar that remind you. It looks for
 * free time after school. It offers that once for each exam it hears of, and asks before it writes anything.
 */
import { isNo, isYes } from '../notices';
import { onNativePhone } from '../phone';
import { comingExams, dayEnds, fullName, isOf, isSubject, sameSubject } from '../school/plan';
import { agenda, items, occurrences, parse, type Entry } from './agenda';
import { KEPT } from './keep';
import { stamp } from './tasks';
import { bare, type Answer, type Extra } from './types';
import { day0, DAYS, MONTHS, readWhen, sayClock } from './when';

export type Test = { id: string; subject: string; day: string };
const LONG = 45; // minutes
const MOST = 5;
const AHEAD = 60; // days
const BEST = [1, 2, 4, 6, 9, 3, 7, 12, 5, 8, 10, 14, 11, 13]; // days before: the last ones first, then further apart
const own = (said: string, next?: Answer['next']): Answer => ({ said, own: true, ...(next && { next }) });

const WORD = /(?:klausur|klassenarbeit|schulaufgabe|prüfung|(?<!haus)arbeit)(?!\p{L})/iu;
/** The subject a calendar entry like "Matheklausur" is about. */
function subjectOf(title: string, subject?: string): string | null {
  if (subject) return fullName(subject);
  if (!WORD.test(title)) return null;
  const words = title.replace(WORD, ' ').replace(/[-–:,.]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !/^(?:in|im|die|der|zur?|schreiben?)$/iu.test(w));
  const w = words.find(isSubject) ?? (isSubject(words.slice(0, 2).join(' ')) ? words.slice(0, 2).join(' ') : null);
  return w ? fullName(w) : null;
}
/** The exams to come: from WebUntis, and those in your calendar. */
export function tests(now = new Date()): Test[] {
  const out: Test[] = comingExams(now).map((e) => ({ id: `u${e.id}`, subject: fullName(e.subject), day: e.date }));
  for (const e of agenda.read()) {
    if (e.id.startsWith(MARK) || e.repeat || !WORD.test(e.title)) continue;
    const subject = subjectOf(e.title, e.subject);
    const day = e.start.slice(0, 10);
    if (subject && occurrences(e, now, day0(now, AHEAD)).length && !out.some((t) => t.day === day && sameSubject(t.subject, subject))) out.push({ id: `e${e.id}`, subject, day });
  }
  return out.filter((t) => t.day > stamp(now, false)).sort((a, b) => (a.day < b.day ? -1 : 1));
}
const MARK = 'lern:';
export const planned = (t: Test): Entry[] => agenda.read().filter((e) => e.id.startsWith(`${MARK}${t.id}:`));

/** When there is room for it on that day; null: no time left. but: entries that don't count. */
export async function slot(day: Date, now = new Date(), but = '\n'): Promise<Date | null> {
  const at = (h: number, m = 0) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime();
  const weekend = day.getDay() % 6 === 0;
  const out = dayEnds(day);
  // An hour to come home and eat.
  const home = out ? at(Number(out.slice(0, 2)), Number(out.slice(3))) + 3_600_000 : 0;
  const first = Math.max(at(weekend ? 11 : 15), home, day0(now).getTime() === day.getTime() ? now.getTime() + 30 * 60_000 : 0);
  const busy = (await items(day, day0(day, 1), { lessons: false, exams: false, tasks: false })).filter((x) => !x.allDay && !x.id.startsWith(but));
  const quarter = 15 * 60_000;
  for (let t = Math.ceil(first / quarter) * quarter; t + LONG * 60_000 <= at(21); t += quarter)
    if (!busy.some((x) => x.start < t + LONG * 60_000 && x.end > t)) return new Date(t);
  return null;
}

export type Session = { start: Date; what: string };
/** topics: [] when you don't know them yet. */
export async function studyPlan(t: Test, topics: string[], now = new Date()): Promise<Session[]> {
  const exam = parse(t.day)!;
  const want = Math.min(MOST, Math.max(3, topics.length + 1));
  const other = new Set(tests(now).filter((x) => x.id !== t.id).map((x) => x.day));
  const got: Date[] = [];
  // Not on the evening before another exam, unless there is no other day.
  for (const strict of [true, false]) for (const back of BEST) {
    const day = day0(exam, -back);
    if (got.length >= want || day < day0(now) || got.some((g) => day0(g).getTime() === day.getTime())) continue;
    if (strict && other.has(stamp(day0(day, 1), false))) continue;
    const free = await slot(day, now, `${MARK}${t.id}:`); // its own old plan makes room
    if (free) got.push(free);
  }
  got.sort((a, b) => a.getTime() - b.getTime());
  const last = got.length - 1;
  return got.map((start, i) => {
    if (i === last && got.length > 1) return { start, what: 'alles wiederholen' };
    if (!topics.length) return { start, what: i === 0 ? 'Überblick und Lücken finden' : 'üben' };
    // More topics than days: several on one.
    const days = Math.max(1, last);
    const mine = topics.filter((_, k) => (topics.length <= days ? k === i % topics.length : Math.floor((k * days) / topics.length) === i));
    return { start, what: mine.join(', ') || 'üben' };
  });
}
export function savePlan(t: Test, list: Session[]): boolean {
  const two = (n: number) => String(n).padStart(2, '0');
  const fresh = list.map((s, i): Entry => {
    const end = new Date(s.start.getTime() + LONG * 60_000);
    return { id: `${MARK}${t.id}:${i}`, title: `${t.subject} lernen: ${s.what}`.slice(0, 100), start: stamp(s.start, true), end: `${stamp(end, false)}T${two(end.getHours())}:${two(end.getMinutes())}`, warn: [0], subject: t.subject };
  });
  return agenda.save([...agenda.read().filter((e) => !e.id.startsWith(`${MARK}${t.id}:`)), ...fresh]);
}

const and = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} und ${l[l.length - 1]}`);
const sayDate = (day: string) => {
  const d = parse(day)!;
  return `${DAYS[d.getDay()]}, ${d.getDate()}. ${MONTHS[d.getMonth()]}`;
};
const short = (d: Date, now = new Date()) => {
  const n = Math.round((day0(d).getTime() - day0(now).getTime()) / 86_400_000);
  return `${n === 0 ? 'heute' : n === 1 ? 'morgen' : n < 7 ? DAYS[d.getDay()] : `${DAYS[d.getDay()]}, ${d.getDate()}. ${MONTHS[d.getMonth()]}`} um ${sayClock(d)}`;
};
const DONT_KNOW = /^(?:weiter|weiß (?:ich )?(?:noch )?nicht|keine ahnung|nein|nö|nee|egal|noch nicht|alles|überspring\p{L}*)$/iu;
const topicsOf = (said: string) => bare(said).replace(/^(?:(?:es )?(?:kommt|kommen) (?:dran )?|(?:die )?themen(?: sind)? |das thema(?: ist)? |über )/iu, '').replace(/ (?:kommt|kommen) dran$/iu, '')
  .split(/\s*[,;\n]\s*| und /u).map((x) => x.trim().slice(0, 60)).filter(Boolean).slice(0, 12);

const topics = (t: Test): Answer => own(`Was kommt in ${t.subject} dran? Sag die Themen, oder „weiter“, wenn du es noch nicht weißt.`, async (said) => {
  if (/\?$/.test(said.trim())) return null;
  return propose(t, DONT_KNOW.test(bare(said)) ? [] : topicsOf(said));
});
async function propose(t: Test, what: string[]): Promise<Answer> {
  const list = await studyPlan(t, what);
  if (!list.length) return own(`Bis zur Klausur in ${t.subject} finde ich in deinem Kalender keine freie Zeit mehr.`);
  const said = list.map((s) => `${short(s.start)}${what.length ? `: ${s.what}` : ''}`);
  return own(`Für ${t.subject} am ${sayDate(t.day)} würde ich ${list.length === 1 ? 'einmal' : `${list.length}-mal`} ${LONG} Minuten einplanen: ${what.length ? said.join('. ') : and(said)}. Soll ich das in den Kalender eintragen?`, async (yes) => {
    if (isNo(yes)) return own('Okay, ich trage nichts ein.');
    if (!isYes(yes) && !/^(?:trag|mach) /iu.test(bare(yes))) return null;
    return own(savePlan(t, list) ? 'Steht im Kalender. Ich erinnere dich jedes Mal. Zeiten kannst du dort ändern.' : 'Das konnte ich nicht speichern, der Speicher ist voll.');
  });
}

const PLAN = /^(?:(?:mach|mache|erstell|erstelle|schreib|bau|plan|plane)(?:st du)? (?:(?:mir|bitte|mal|einen|ein|den|neuen) )*(?:lernplan|klausurplan|klausur-plan)|(?:neuer )?(?:lernplan|klausurplan|klausur-plan)|(?:plane?|verteil\p{L}*) (?:mir )?(?:das )?lernen)(?!\p{L})(.*)$/iu;
/** What follows "Lernplan": a subject, a day. */
function wanted(said: string): { subject: string; day: string } | null {
  const m = bare(said).match(PLAN);
  if (!m) return null;
  const w = readWhen(m[1]);
  const words = (w?.dated ? w.rest : m[1]).replace(WORD, ' ').replace(/[-–:,.]/g, ' ').split(/\s+/).filter(Boolean);
  const subject = words.find((x) => x.length > 1 && !/^(?:für|die|der|das|am|in|zu[mr]?|mein\p{L}*|nächste[nr]?|den)$/iu.test(x) && isSubject(x));
  const rest = words.filter((x) => x !== subject && !/^(?:für|die|der|das|am|in|im|zu[mr]?|mein\p{L}*|nächste[nr]?|den|bis|klausuren|von)$/iu.test(x));
  if (rest.length > 1) return null; // about something else
  return { subject: subject ? fullName(subject) : '', day: w?.dated ? stamp(w.start, false) : '' };
}
async function start(want: { subject: string; day: string }): Promise<Answer> {
  const soon = tests();
  const mine = soon.filter((t) => (!want.subject || isOf({ subject: t.subject }, want.subject)) && (!want.day || t.day === want.day));
  if (mine.length === 1 || (mine.length && want.subject)) return topics(mine[0]);
  if (want.subject && want.day) {
    if (want.day <= stamp(new Date(), false)) return own('Dafür ist es zu spät, der Tag ist schon da.');
    return topics({ id: `v${want.subject}-${want.day}`, subject: want.subject, day: want.day });
  }
  if (mine.length) return own(`Für welche Klausur? ${and(mine.slice(0, 4).map((t) => `${t.subject} am ${sayDate(t.day)}`))}.`, async (said) => {
    const one = mine.find((t) => bare(said).split(/[\s,.]+/).some((w) => w.length > 1 && isSubject(w) && sameSubject(w, t.subject)));
    return one ? topics(one) : null;
  });
  return own(`${want.subject ? `Wann schreibst du ${want.subject}?` : 'Ich kenne noch keine Klausur von dir. Was schreibst du, und wann?'}`, async (said) => {
    const got = wanted(`Lernplan ${want.subject} ${bare(said).replace(/^(?:ich schreibe|wir schreiben|am) /iu, '')}`);
    return got?.subject && got.day ? start(got) : null;
  });
}

const ASKED = 'ultron.phone.study.asked';
const asked = (): string[] => {
  try {
    const l = JSON.parse(localStorage.getItem(ASKED) || '[]');
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
};
/** The next exam he should offer a plan for: two days to three weeks away, not asked yet, none there. */
export const offer = (now = new Date()): Test | null => {
  const [from, to] = [stamp(day0(now, 2), false), stamp(day0(now, 21), false)];
  const done = asked();
  return tests(now).find((t) => t.day >= from && t.day <= to && !done.includes(t.id) && !planned(t).length) ?? null;
};
const OFFER = 'ultron.phone.study.offer';
export const offers = (): boolean => localStorage.getItem(OFFER) !== 'off';
export const setOffers = (on: boolean): void => localStorage.setItem(OFFER, on ? 'on' : 'off');

export const study: Extra = {
  hears: (said) => !!wanted(said),
  async answer(said) {
    const want = wanted(said);
    return want && start(want);
  },
  listen(h) {
    if (!onNativePhone()) return () => undefined;
    let soon = 0, told = false;
    const go = () => {
      const now = new Date();
      const out = dayEnds(now);
      // Not out loud in the middle of a lesson.
      const inSchool = !!out && now.getHours() >= 6 && stamp(now, true).slice(11) < out;
      const t = told || inSchool || !offers() || document.visibilityState !== 'visible' ? null : offer(now);
      if (!t) return;
      if (h.busy()) return later(60_000);
      told = true; // one a day is enough: the next one when the app starts again
      localStorage.setItem(ASKED, JSON.stringify([...asked().slice(-60), t.id]));
      h.answer(own(`Am ${sayDate(t.day)} schreibst du ${t.subject}. Soll ich dir das Lernen auf die Tage davor verteilen?`, async (yes) => {
        if (isNo(yes)) return own('Okay. Wenn du es doch willst, sag „Lernplan“.');
        return isYes(yes) ? topics(t) : null;
      }));
    };
    const later = (ms = 8000) => (clearTimeout(soon), void (soon = window.setTimeout(go, ms)));
    const look = () => later();
    later();
    window.addEventListener(KEPT, look);
    return () => (clearTimeout(soon), window.removeEventListener(KEPT, look));
  },
};
