/**
 * Questions about school, answered from what WebUntis gave (lib/school). No AI is involved. Whatever teachers wrote there is only read out,
 * never understood as a command.
 */
import { begins, comingExams, dateOf, dayEnds, dayStarts, ends, fullName, isOf, isSubject, lessonsOn, merged, nextLesson, nowAndNext, openHomework, takesPlace, title } from '../school/plan';
import { school, type Homework, type Lesson, type School } from '../school/school';
import { startSchool, syncNow, untisState } from '../school/untis';
import { openTasks, sayDue, stamp } from './tasks';
import { bare, type Answer, type Ctx, type Extra } from './types';
import { day0, parseDay, sayClock, sayWhen } from './when';

// ------------------------------------------------------------------- understanding

const I = String.raw`(?:ich|wir)`;
const HAVE = String.raw`(?:habe|hab|haben)`;
const F = String.raw`(?: (?:denn|eigentlich|noch|so|alles|mal|nochmal|genau|überhaupt|bis|für|dann|wohl|bei mir))*`; // little words in between
const WHEN = String.raw`(?:wann|ab wann|um wie ?viel uhr|wie früh|wie spät)`;
const PLAN = String.raw`(?:(?:den|dem|der|meinen|meinem|mein|unseren?|das) )?stundenplan`;
const IN = String.raw`(?:in der schule|im unterricht|(?:auf|in|laut) ${PLAN}|im stundenplan)`;
const NOW = String.raw`(?:jetzt(?: gerade)?|gerade|im moment|in dieser stunde)`;
const NEXT = String.raw`(?:(?:jetzt )?(?:als nächste[sn]?|gleich)|nach der pause|(?:in der )?nächsten? stunde)`;
const SUBJECT = String.raw`([\p{L}][\p{L}\- ]{0,28}?)`;
const ANY = String.raw`(?:(?:die|der|den|das|eine?n?|meine?n?|unsere?n?|wieder|nächste[rnsm]?|das nächste mal|nächstes mal|als nächstes|irgendeine?n?) )*`;
const WORK = String.raw`hausaufgaben?`;
const TEST = String.raw`(?:klausur|klassenarbeit|arbeit|test|prüfung|schulaufgabe)(?:en|s|n)?`; // with "schreiben"
const EXAM = String.raw`(?:klausur|klassenarbeit)(?:en)?`; // clear by itself
const re = (s: string) => new RegExp(`^${s}$`, 'iu');

type Do = 'day' | 'show' | 'now' | 'next' | 'ends' | 'starts' | 'back' | 'off' | 'room' | 'when' | 'has' | 'exams' | 'work' | 'sync';
/** A subject stands in the groups. It must be one, or the sentence isn't about school. dated: only with a day. */
const SENTENCES: [Do, RegExp, 'dated'?][] = [
  ['sync', re(String.raw`(?:hole?|lade?|aktualisiere?|erneuere?|gleiche?|synchronisiere?|prüfe?)(?: (?:mir|mal|bitte))*(?: (?:mit|das))? (?:${PLAN}|(?:web ?)?untis)(?: (?:neu|ab|noch ?mal|jetzt|von (?:web ?)?untis|herunter|runter))*`)],
  ['sync', re(String.raw`(?:${PLAN}|(?:web ?)?untis) (?:aktualisieren|neu laden|neu holen|abgleichen|synchronisieren)`)],
  ['show', re(String.raw`(?:zeige?|öffne)(?: (?:mir|mal|bitte))* ${PLAN}(?: an)?`)],
  ['day', re(String.raw`was ${HAVE} ${I}${F} (?:${IN}|für (?:fächer|stunden|unterricht)(?: ${IN})?)`)],
  ['day', re(String.raw`was (?:steht|ist|gibt es|kommt)${F} ${IN}(?: (?:an|dran))?`)],
  ['day', re(String.raw`(?:welche|was für) (?:fächer|(?:schul|unterrichts)stunden|unterricht) ${HAVE} ${I}${F}(?: ${IN})?`)],
  ['day', re(String.raw`(?:welche|wie viele) stunden ${HAVE} ${I}${F}`), 'dated'],
  ['day', re(String.raw`(?:welche|wie viele) stunden ${HAVE} ${I}${F} (?:${IN}|schule|unterricht)`)],
  ['day', re(String.raw`${HAVE} ${I}${F} (?:schule|unterricht)`)],
  ['day', re(String.raw`(?:(?:wie (?:ist|sieht)|was sagt|lies|sag)(?: (?:mir|mal|denn))* )?${PLAN}(?: (?:aus|vor|für))?`)],
  ['now', re(String.raw`was ${HAVE} ${I}${F} (?:${IN} )?${NOW}(?: (?:${IN}|für (?:ein fach|eine stunde|unterricht)))?`)],
  ['now', re(String.raw`welche[ns]? (?:fach|stunde|unterricht) (?:${HAVE} ${I}|ist|läuft)${F} ${NOW}`)],
  ['next', re(String.raw`(?:was|welche[ns]? (?:fach|stunde|unterricht)) ${HAVE} ${I}${F} ${NEXT}(?: (?:${IN}|für (?:ein fach|eine stunde|unterricht)))?`)],
  ['next', re(String.raw`(?:welche[ns]? (?:fach|stunde) kommt${F} (?:als nächstes|danach|gleich)|was ist meine nächste (?:schul|unterrichts)?stunde)`)],
  ['back', re(String.raw`wann (?:${HAVE} ${I}|ist|beginnt|fängt)${F} (?:die |der )?(?:wieder (?:schule|unterricht)|(?:schule|unterricht) wieder)(?: (?:an|los))?`)],
  ['ends', re(String.raw`${WHEN} ${HAVE} ${I}${F} (?:schulschluss|unterrichtsschluss|schulende|(?:die )?schule (?:aus|zu ende|vorbei|fertig))`)],
  ['ends', re(String.raw`${WHEN} (?:ist|endet)${F} (?:der |mein )?(?:schulschluss|schulende|unterrichtsschluss)`)],
  ['ends', re(String.raw`${WHEN} (?:ist|hört)${F} (?:die |der |mein )?(?:schule|unterricht) (?:aus|auf|zu ende|vorbei|fertig)`)],
  ['ends', re(String.raw`${WHEN} endet${F} (?:die |der |mein )?(?:schule|unterricht)`)],
  ['ends', re(String.raw`(?:wie lange|bis wann|bis wie ?viel uhr) (?:${HAVE} ${I}|geht)${F} (?:die |der )?(?:schule|unterricht)`)],
  ['ends', re(String.raw`${WHEN} (?:komme|bin|darf|kann) ich${F} (?:aus der schule(?: (?:raus|gehen))?|mit der schule fertig|von der schule nach hause)`)],
  ['starts', re(String.raw`${WHEN} (?:fängt|beginnt|startet|geht)${F} (?:die |der |mein |meine )?(?:schule|unterricht|erste stunde)(?: (?:an|los))?`)],
  ['starts', re(String.raw`${WHEN} ${HAVE} ${I}${F} (?:schule|unterricht|(?:die |meine )?erste stunde)`)],
  ['starts', re(String.raw`${WHEN} (?:muss|soll) ich${F} (?:zur|in der|in die) schule(?: (?:sein|gehen|los|da sein))?`)],
  ['off', re(String.raw`(?:fällt|fallen)${F} (?:(?:irgend)?(?:was|etwas)|(?:eine|die (?:erste|letzte)) stunde|stunden|(?:der )?unterricht|(?:die )?schule)${F}(?: ${IN})? aus`)],
  ['off', re(String.raw`(?:fällt|fallen)${F} (?:die |der )?${SUBJECT}(?:stunden?|unterricht)?${F} aus`)],
  ['off', re(String.raw`(?:was|welche (?:stunden?|fächer)) (?:fällt|fallen|entfällt|entfallen)${F}(?: ${IN})?(?: aus)?`)],
  ['off', re(String.raw`(?:${HAVE} ${I}|gibt es)${F} (?:eine? |irgendwelche )?(?:vertretung(?:en|sstunden?|sunterricht)?|(?:unterrichts|stunden)?ausf(?:a|ä)lle?|ausfall|entfall|freistunden?|änderungen (?:im|am) stundenplan|stundenplanänderungen)(?: ${IN})?`)],
  ['room', re(String.raw`(?:in )?welche[mnr] (?:klassen)?raum (?:${HAVE} ${I}|ist|sind|findet|muss ${I}|bin ich)${F}(?: (?:${NOW}|${NEXT}))?(?: (?:unterricht|(?:die |der )?${SUBJECT}))?(?: (?:statt|hin|sein))?`)],
  ['room', re(String.raw`wo ${HAVE} ${I}${F}(?: (?:${NOW}|${NEXT}))? (?:unterricht|${SUBJECT})`)],
  ['exams', re(String.raw`wann (?:schreibe?|schreiben) ${I}${F} ${ANY}(?:${SUBJECT}[- ]?)??(?:${TEST})?(?: in ${SUBJECT})?`)],
  ['exams', re(String.raw`(?:schreibe?|schreiben) ${I}${F} ${ANY}(?:${SUBJECT}[- ]?)??(?:${TEST})(?: in ${SUBJECT})?`)],
  ['exams', re(String.raw`wann (?:ist|sind|${HAVE} ${I})${F} ${ANY}(?:${SUBJECT}[- ]?)??(?:${EXAM})(?: in ${SUBJECT})?`)],
  ['exams', re(String.raw`${HAVE} ${I}${F} ${ANY}(?:${SUBJECT}[- ]?)??(?:${EXAM})(?: in ${SUBJECT})?`)],
  ['exams', re(String.raw`(?:welche|was für|wie viele) (?:(?:${TEST}) (?:schreibe?|schreiben) ${I}|(?:${EXAM}) (?:${HAVE} ${I}|stehen|kommen|sind|gibt es))${F}(?: in ${SUBJECT})?(?: (?:an|vor mir|auf mich zu))?`)],
  ['exams', re(String.raw`(?:(?:was|wann) sind |zeige? (?:mir )?|nenne? (?:mir )?)?(?:meine|die) (?:nächsten )?${EXAM}`)],
  ['work', re(String.raw`(?:welche|was für|wie viele) (?:offenen )?${WORK} (?:${HAVE} ${I}|muss ${I}|müssen wir|sind|gibt es|stehen an)${F}(?: (?:in|für) ${SUBJECT})?${F}(?: (?:auf|offen|machen|erledigen|zu machen))?`)],
  ['work', re(String.raw`(?:${HAVE} ${I}|gibt es)${F} (?:irgendwelche |offene )?(?:in ${SUBJECT} )?${WORK}(?: (?:in|für) ${SUBJECT})?(?: (?:auf|offen|zu machen))?`)],
  ['work', re(String.raw`was ${HAVE} ${I}${F}(?: in ${SUBJECT})?${F} auf`)],
  ['work', re(String.raw`(?:(?:was sind|zeige?|lies|sag|nenne?)(?: mir)? )?(?:die|meine) (?:offenen )?${WORK}(?: (?:an|vor))?`)],
  ['when', re(String.raw`wann (?:${HAVE} ${I}|ist)${F} ${ANY}${SUBJECT}(?:stunde|unterricht)?`)],
  ['has', re(String.raw`${HAVE} ${I}${F} ${SUBJECT}(?:unterricht)?`), 'dated'],
];

type Ask = { do: Do; subject: string; day: ReturnType<typeof parseDay>; q: string };
export function understand(said: string, now = new Date()): Ask | null {
  const q = bare(said).replace(/stunden plan/giu, 'Stundenplan');
  const day = parseDay(q, now);
  const rest = day ? day.rest : q;
  for (const [what, sentence, dated] of SENTENCES) {
    const m = rest.match(sentence);
    if (!m || (dated && !day)) continue;
    const subject = m.slice(1).find(Boolean)?.trim() ?? '';
    if (subject && !isSubject(subject)) continue;
    if (what === 'exams' && /^wann schreib\S* \S+$/iu.test(rest)) continue; // "Wann schreibe ich?"
    return { do: what, subject, day, q };
  }
  return null;
}

// ----------------------------------------------------------------------- answering

const own = (said: string): Answer => ({ said, own: true });
const up = (s: string) => s.charAt(0).toLocaleUpperCase('de') + s.slice(1);
const and = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} und ${l[l.length - 1]}`);
/** To be read out: one line, not endless. */
const plain = (text: string, most = 120) => {
  const t = text.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  return t.length > most ? `${t.slice(0, most).replace(/ \S*$/, '')} …` : t;
};
const name = (l: Lesson) => plain(title(l), 40);
const names = (list: Lesson[]) => and([...new Set(list.map(name))]);
const time = (t: string) => sayClock(dateOf('2027-01-01', t));
const room = (l: Lesson) => (l.room ? ` in Raum ${plain(l.room, 20)}` : '');
const when = (d: Date, now: Date) => sayWhen(d, true, now);
const DAY_NAMES = ['heute', 'morgen', 'übermorgen'];

/** Cancelled, taken by somebody else, moved to another room: '' when all is as always. dated: names the day each time. */
function changes(list: Lesson[], now: Date, dated = false): string {
  const say = (l: Lesson) => `${dated ? `${when(begins(l), now)} ` : ''}${name(l)}${dated ? ` um ${time(l.from)}` : ''}`;
  const of = (kind: Lesson['kind']) => [...new Set(list.filter((l) => l.kind === kind).map(say))];
  const [off, other, moved] = [of('cancelled'), of('substitute'), list.filter((l) => l.kind === 'changed')];
  return [
    off.length && `${up(and(off))} ${off.length > 1 ? 'fallen' : 'fällt'} aus.`,
    other.length && `Vertretung: ${and(other)}.`,
    moved.length && `Geändert: ${and([...new Set(moved.map((l) => say(l) + room(l)))])}.`,
  ].filter(Boolean).join(' ');
}

function sayDay(date: Date, called: string, now: Date): string {
  const all = merged(lessonsOn(date));
  const on = all.filter(takesPlace);
  if (!all.length) return `${up(called)} hast du keine Schule.`;
  if (!on.length) return `${up(called)} fällt alles aus: ${names(all)}.`;
  if (ends(on[on.length - 1]) <= now && called === 'heute') return 'Heute hast du keine Schule mehr.';
  return `${up(called)} hast du von ${time(dayStarts(date)!)} bis ${time(dayEnds(date)!)} Schule: ${names(on)}. ${changes(all, now)}`.trim();
}

function sayNext(l: Lesson | null, now: Date): string {
  if (!l) return 'In den nächsten Wochen steht nichts mehr in deinem Stundenplan.';
  const how = l.kind === 'substitute' ? ', mit Vertretung' : '';
  if (l.date === stamp(now, false)) return `Als Nächstes hast du um ${time(l.from)} ${name(l)}${room(l)}${how}.`;
  return `Heute hast du nichts mehr. Weiter geht es ${when(begins(l), now)} um ${time(l.from)} mit ${name(l)}${room(l)}${how}.`;
}

/** The lesson *subject* you mean: the one you are in, else the next. */
const lessonOf = (subject: string, now: Date): Lesson | null => {
  const at = nowAndNext(now);
  if (!subject) return at.now ?? at.next;
  return at.now && isOf(at.now, subject) ? at.now : nextLesson(subject, now);
};

/** From WebUntis, and what you told Ultron yourself. */
function homework(s: School | null, now: Date): Homework[] {
  const told = openTasks().filter((t) => t.subject && !t.untis).map((t): Homework => ({ id: t.id, subject: t.subject!, due: t.due?.slice(0, 10) ?? '', given: '', text: t.text, done: false }));
  return [...openHomework(now, s), ...told].sort((a, b) => ((a.due || '9') < (b.due || '9') ? -1 : 1));
}

function answer(ask: Ask, s: School, now: Date, ctx: Ctx): Answer | null {
  const { day, subject } = ask;
  const one = day && day.to.getTime() <= day0(day.from, 1).getTime() ? day : null; // a single day
  if (ask.do === 'exams') {
    if (!s.exams.length && s.notes.some((n) => /Klausuren/.test(n))) return own(s.notes.find((n) => /Klausuren/.test(n))!);
    const list = comingExams(now, s).filter((e) => (!subject || isOf(e, subject)) && (!day || (dateOf(e.date) >= day.from && dateOf(e.date) < day.to)));
    const of = subject ? ` in ${up(subject)}` : '';
    if (!list.length) return own(`${day ? `${up(day.name)} steht` : 'Es steht'} keine Klausur${of} in WebUntis.`);
    const say = (e: (typeof list)[number]) => `${plain(fullName(e.subject), 40)} ${e.from ? sayWhen(dateOf(e.date, e.from), false, now) : when(dateOf(e.date), now)}`;
    if (list.length === 1 || !(day || /klausuren|arbeiten|tests|prüfungen/iu.test(ask.q))) return own(`Deine nächste Klausur ist ${say(list[0])}.`);
    return own(`${list.length} Klausuren stehen an: ${list.slice(0, 4).map(say).join('. ')}.${list.length > 4 ? ` Und ${list.length - 4} weitere.` : ''}`);
  }
  if (ask.do === 'work') return sayWork(ask, s, now);

  if (!s.lessons.length) return own(s.notes.find((n) => /Stundenplan/.test(n)) ?? 'In WebUntis steht für die nächsten Wochen kein Unterricht.');
  if (subject && !s.lessons.some((l) => isOf(l, subject))) return null; // not one of yours: perhaps it stands in the calendar
  if (day && day.from >= day0(new Date(s.at), 29)) return own('So weit reicht der Stundenplan noch nicht.');
  const today = day0(now);
  if (ask.do === 'show') return ctx.show('school', day ? stamp(day.from, false) : ''), own(one ? sayDay(one.from, one.name, now) : 'Hier ist dein Stundenplan.');
  if (ask.do === 'now') {
    const at = nowAndNext(now);
    if (at.now) return own(`Jetzt hast du ${name(at.now)}${room(at.now)}, bis ${time(at.now.to)}.${at.now.kind === 'substitute' ? ' Es ist Vertretung.' : ''}`);
    return own(`Gerade hast du keinen Unterricht. ${sayNext(at.next, now)}`);
  }
  if (ask.do === 'next') return own(sayNext(nowAndNext(now).next, now));
  if (ask.do === 'back') {
    const l = nowAndNext(dateOf(stamp(now, false), '23:59')).next;
    return own(l ? `Schule hast du wieder ${when(begins(l), now)}, ab ${time(l.from)}.` : sayNext(null, now));
  }
  if (ask.do === 'room') {
    const l = day ? merged(lessonsOn(day.from)).find((x) => takesPlace(x) && (!subject || isOf(x, subject)) && ends(x) > now) ?? null : lessonOf(subject, now);
    if (!l) return own(day ? `${up(day.name)} hast du ${subject ? up(subject) : 'das'} nicht.` : sayNext(null, now));
    const at = begins(l) <= now ? 'jetzt' : `${when(begins(l), now)} um ${time(l.from)}`;
    return own(l.room ? `${name(l)} ist ${at}${room(l)}.` : `Für ${name(l)} ${at} steht kein Raum im Stundenplan.`);
  }
  if (ask.do === 'when' || ask.do === 'has') {
    if (!day) {
      const l = nextLesson(subject, now)!;
      return own(l ? `${name(l)} hast du wieder ${when(begins(l), now)} um ${time(l.from)}${room(l)}.` : `${up(subject)} steht in den nächsten Wochen nicht im Stundenplan.`);
    }
    const list = merged(s.lessons.filter((l) => isOf(l, subject) && begins(l) >= day.from && begins(l) < day.to));
    const on = list.filter(takesPlace);
    if (on.length) return own(`${ask.do === 'has' ? 'Ja, ' : ''}${name(on[0])} hast du ${one ? `${one.name} ` : ''}${and(on.slice(0, 5).map((l) => (one ? `um ${time(l.from)}${room(l)}` : `${when(begins(l), now)} um ${time(l.from)}`)))}.`);
    return own(list.length ? `${up(name(list[0]))} fällt ${day.name} aus.` : `Nein, ${day.name} hast du kein ${up(subject)}.`.replace(/^Nein, (.)/, (all, c: string) => (ask.do === 'has' ? all : c.toLocaleUpperCase('de'))));
  }
  if (ask.do === 'off') {
    const [from, to] = [day && day.from > now ? day.from : now, day ? day.to : day0(today, 7)];
    const list = merged(s.lessons.filter((l) => ends(l) > from && begins(l) < to && (!subject || isOf(l, subject))));
    const called = day ? day.name : 'in den nächsten sieben Tagen';
    if (!list.length) return own(subject ? `${up(called)} hast du kein ${up(subject)}.` : `${up(called)} hast du ${called === 'heute' ? 'keine Schule mehr' : 'keine Schule'}.`);
    const said = changes(list, now, !one);
    if (list.some((l) => !takesPlace(l))) return own(one ? `${up(called)}: ${said}` : said);
    return own(`Nein, ${called} fällt ${subject ? up(subject) : 'nichts'} ${subject ? 'nicht ' : ''}aus.${said ? ` ${said}` : ''}`);
  }
  if (ask.do === 'day' && day && !one) {
    const list = merged(s.lessons.filter((l) => begins(l) >= day.from && begins(l) < day.to && ends(l) > now));
    ctx.show('school', stamp(day.from, false));
    if (!list.length) return own(`${up(day.name)} hast du keine Schule.`);
    return own(`Hier ist dein Stundenplan. ${changes(list, now, true) || 'Es fällt nichts aus.'}`);
  }
  // Without a day: today, or the next one with school when that is over.
  const edge = ask.do === 'starts' ? dayStarts(today) : ask.do === 'ends' ? dayEnds(today) : '23:59';
  const later = nowAndNext(day0(today, 1)).next;
  const date = one?.from ?? (later && !(edge && dateOf(stamp(today, false), edge) > now) ? day0(begins(later)) : today);
  const away = [0, 1, 2].find((n) => day0(today, n).getTime() === date.getTime());
  const called = one?.name ?? (away === undefined ? when(date, now) : DAY_NAMES[away]);
  const [first, last] = [dayStarts(date), dayEnds(date)];
  if (ask.do === 'day' || !first || !last) return own(sayDay(date, called, now));
  if (ask.do === 'starts') {
    const l = lessonsOn(date).find(takesPlace)!;
    const gone = lessonsOn(date).filter((x) => !takesPlace(x) && x.from < first);
    return own(`${up(called)} fängt die Schule um ${time(first)} an, mit ${name(l)}${room(l)}.${gone.length ? ` ${names(gone)} davor fällt aus.` : ''}`);
  }
  const lost = lessonsOn(date).filter((x) => !takesPlace(x) && x.to > last);
  return own(`${up(called)} hast du um ${time(last)} Schulschluss.${lost.length ? ` ${names(lost)} danach fällt aus.` : ''}`);
}

function sayWork(ask: Ask, s: School | null, now: Date): Answer {
  const { day, subject } = ask;
  const until = /(?<!\p{L})bis(?!\p{L})/iu.test(ask.q);
  // "heute auf": what there is to do today, not what is due.
  const due = day && day.name !== 'heute' ? day : null;
  const list = homework(s, now).filter((h) => (!subject || isOf(h, subject)) && (!due || (h.due && dateOf(h.due) < due.to && (until || dateOf(h.due) >= due.from))));
  if (!list.length) {
    const hidden = s?.notes.find((n) => /Hausaufgaben/.test(n));
    if (hidden && !s!.homework.length) return own(`${hidden} Sag mir einfach, was du aufhast.`);
    return own(`${due ? `${up(until ? 'bis ' + due.name : due.name)} hast` : 'Du hast'}${due ? ' du' : ''} keine offenen Hausaufgaben${subject ? ` in ${up(subject)}` : ''}.`);
  }
  const say = (h: Homework) => `${h.subject ? `${plain(fullName(h.subject), 40)}, ` : ''}${h.due ? `${sayDue(h.due)}: ` : ''}${plain(h.text)}`;
  return own(`Du hast ${list.length === 1 ? 'eine Hausaufgabe' : `${list.length} Hausaufgaben`} auf. ${list.slice(0, 5).map((h) => up(say(h)).replace(/[.]?$/, '.')).join(' ')}${list.length > 5 ? ` Und ${list.length - 5} weitere.` : ''}`);
}

const SIGN_IN = 'Dafür brauche ich deinen Stundenplan. Melde dich einmal bei WebUntis an, hier ist die Seite dafür.';
/** Subjects that are also something you do elsewhere. */
const HOBBY = /^(?:sport|musik|kunst|technik|theater|literatur|recht|wirtschaft)$/iu;

export const schoolExtra: Extra = {
  hears: (said) => !!understand(said),
  async answer(said, ctx) {
    const ask = understand(said);
    if (!ask) return null;
    if (ask.do === 'sync') {
      const at = await untisState();
      if (!at?.signedIn || at.again) return ctx.show('school'), own(at?.again ? at.error : SIGN_IN);
      try {
        await syncNow();
      } catch (e) {
        return own((e as Error).message);
      }
      const news = changes(merged((school()?.lessons ?? []).filter((l) => ends(l) > new Date() && begins(l) < day0(new Date(), 3))), new Date(), true);
      return own(`Der Stundenplan ist frisch geholt. ${news || 'In den nächsten Tagen ist alles wie immer.'}`);
    }
    if (!school()) {
      if (ask.do === 'work' && homework(null, new Date()).length) return sayWork(ask, null, new Date());
      if (ask.subject && HOBBY.test(ask.subject) && (ask.do === 'when' || ask.do === 'has')) return null;
      if (!(await untisState())?.signedIn) return ctx.show('school'), own(SIGN_IN);
      try {
        await syncNow();
      } catch (e) {
        return own((e as Error).message);
      }
    }
    const s = school();
    if (!s) return own('Von WebUntis kam noch nichts an. Versuch es gleich noch einmal.');
    const now = new Date();
    const got = answer(ask, s, now, ctx);
    const old = now.getTime() - s.at > 36 * 3_600_000;
    return got && old ? { ...got, said: `${got.said} Das ist aber der Stand von ${sayWhen(new Date(s.at), false, now).replace(/^am /, '')}.` } : got;
  },
  listen: () => startSchool(),
};
