/**
 * Talking about your calendar. What you say goes straight into Ultron's own one (agenda.ts), can be moved, renamed,
 * repeated and, after your yes, deleted. The Android calendar is only read. No AI is involved. Titles and places may
 * be written by others: they are only ever read out, never understood as a command.
 */
import { invoke } from '@tauri-apps/api/core';
import { isNo, isYes } from '../notices';
import { onNativePhone } from '../phone';
import { school } from '../school/school';
import { memoryHits } from '../skills';
import { merged } from '../school/plan';
import { agenda, changeEntry, events, items, occurrences, parse, removeEntry, type Entry, type Event, type Item, type Repeat, type Scope } from './agenda';
import { elsewhere, stamp } from './tasks';
import { bare, type Answer, type Extra } from './types';
import { DAYS, day0, MONTHS, parseDay, readWhen, sayClock, sayWhen } from './when';

export { events, type Event };
/** An appointment on its way in; an all-day end is the midnight after the last day. */
type Draft = { title: string; start: Date; end?: Date; allDay: boolean; place?: string; repeat?: Repeat };

const YEAR = 366;
const MOST = 6; // events read out at once

export const calendarState = (): Promise<'ask' | 'ready' | 'none'> =>
  onNativePhone() ? invoke<{ state: 'ask' | 'ready' | 'none' }>('plugin:ultroncalendar|state').then((r) => r.state, () => 'none' as const) : Promise.resolve('none' as const);
/** Android's question, once you have been told what for. true: allowed. */
export const allowCalendar = (): Promise<boolean> => invoke<{ state: string }>('plugin:ultroncalendar|allow').then((r) => r.state === 'ready', () => false);
/** Neither the Android calendar, nor anything of your own: then there is nothing to say about "no appointments". */
export const noCalendar = async (): Promise<boolean> => !agenda.read().length && !school() && (await calendarState()) !== 'ready';

const clean = (text: string) => text.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, 80) || 'ohne Titel';
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const own = (said: string, next?: Answer['next']): Answer => ({ said, own: true, ...(next && { next }) });
const FULL = 'Das konnte ich nicht speichern, der Speicher ist voll.';

/** "heute", "diese Woche" …: the events, to be spoken. */
export function sayEvents(list: Pick<Event, 'title' | 'start' | 'allDay' | 'place'>[], day: string): string {
  if (!list.length) return `${upper(day)} steht nichts in deinem Kalender.`;
  const spread = /Woche|Monat|Tagen/.test(day) || new Set(list.map((e) => day0(new Date(e.start)).getTime())).size > 1;
  const line = (e: (typeof list)[number]) => {
    const start = new Date(e.start);
    const date = spread ? `${DAYS[start.getDay()]}, ${start.getDate()}.${start.getMonth() + 1}. ` : '';
    return `${date}${e.allDay ? 'ganztägig' : `um ${sayClock(start)}`}: ${clean(e.title)}${e.place ? `, ${clean(e.place)}` : ''}.`;
  };
  const count = list.length === 1 ? 'einen Termin' : `${list.length} Termine`;
  const more = list.length > MOST ? ` Und ${list.length - MOST} weitere.` : '';
  return `${upper(day)} hast du ${count}. ${list.slice(0, MOST).map((e) => upper(line(e))).join(' ')}${more}`;
}

/** The first and last lesson of one day, in a few words; '' without school. */
function sayLessons(from: Date, to: Date, day: string, after = from): string {
  const s = school();
  if (!s) return '';
  const first = stamp(from, false), end = stamp(day0(to, to.getHours() || to.getMinutes() ? 1 : 0), false);
  const there = merged(s.lessons).filter((l) => l.date >= first && l.date < end);
  const held = there.filter((l) => l.kind !== 'cancelled');
  const days = new Set(held.map((l) => l.date)).size;
  if (daysOf(from, to) > 1) return days ? `Schule hast du an ${days === 1 ? 'einem Tag' : `${days} Tagen`}.` : '';
  const off = [...new Set(there.filter((l) => l.kind === 'cancelled').map((l) => clean(l.name || l.subject)))];
  const gone = off.length ? ` ${off.join(' und ')} ${off.length > 1 ? 'fallen' : 'fällt'} aus.` : '';
  if (!held.length) return gone.trim();
  const last = held.reduce((a, l) => (l.to > a ? l.to : a), '');
  if (parse(`${first}T${last}`)! <= after) return '';
  return `${upper(day)} hast du Schule von ${sayClock(parse(`${first}T${held[0].from}`)!)} bis ${sayClock(parse(`${first}T${last}`)!)}.${gone}`;
}
const daysOf = (from: Date, to: Date) => Math.round((day0(to, to.getHours() || to.getMinutes() ? 1 : 0).getTime() - day0(from).getTime()) / 86_400_000);

/** Appointments and exams, what is due, and school in short. */
export function sayDay(list: Item[], from: Date, to: Date, day: string): string {
  const dates = list.filter((x) => x.kind !== 'task' && x.kind !== 'lesson');
  const due = list.filter((x) => x.kind === 'task');
  const lessons = sayLessons(from, to, day);
  const tasks = due.length ? `Fällig: ${due.slice(0, MOST).map((x) => clean(x.title)).join(', ')}${due.length > MOST ? ' und mehr' : ''}.` : '';
  if (!dates.length && !tasks && !lessons) return sayEvents([], day);
  const said = dates.length ? sayEvents(dates, day) : '';
  return [said, !said && !lessons ? `${upper(day)} ist ${tasks.charAt(0).toLowerCase()}${tasks.slice(1)}` : tasks, lessons].filter(Boolean).join(' ');
}

// ------------------------------------------------------------------- an entry

const until = (e: Draft) => e.end ?? (e.allDay ? day0(e.start, 1) : new Date(e.start.getTime() + 3_600_000));
const date = (d: Date) => `${d.getDate()}. ${MONTHS[d.getMonth()]}`;
export function sayRepeat(r: Repeat, start: Date): string {
  const n = r.step > 1 ? r.step : 0, name = DAYS[start.getDay()];
  const how = r.every === 'day' ? (n ? `alle ${n} Tage` : 'jeden Tag')
    : r.every === 'week' ? (n ? `alle ${n} Wochen ${name.toLowerCase()}s` : `jeden ${name}`)
    : r.every === 'month' ? `${n ? `alle ${n} Monate` : 'jeden Monat'} am ${start.getDate()}.`
    : `${n ? `alle ${n} Jahre` : 'jedes Jahr'} am ${date(start)}`;
  const last = parse(r.until);
  return `${how}${last ? ` bis ${date(last)}${last.getFullYear() === new Date().getFullYear() ? '' : ` ${last.getFullYear()}`}` : ''}`;
}
function describe(e: Draft): string {
  if (e.repeat) {
    const clock = e.allDay ? '' : ` um ${sayClock(e.start)}${e.end ? ` bis ${sayClock(e.end)}` : ''}`;
    const once = e.repeat.every === 'day' || e.repeat.every === 'week' || e.repeat.step > 1;
    return `${sayRepeat(e.repeat, e.start)}${clock}${once ? `, zum ersten Mal ${sayWhen(e.start, true)}` : ''}`;
  }
  const when = sayWhen(e.start, e.allDay);
  if (!e.end) return `${when}${e.allDay ? ', ganztägig' : ''}`;
  if (!e.allDay) return `${when} bis ${sayClock(e.end)}`;
  const last = day0(e.end, -1);
  return last > e.start ? `${when} bis ${sayWhen(last, true)}` : `${when}, ganztägig`;
}

/** As it is kept. */
function toEntry(e: Draft): Omit<Entry, 'id'> {
  const last = e.end && (e.allDay ? day0(e.end, -1) : e.end);
  return {
    title: e.title, start: stamp(e.start, !e.allDay),
    ...(last && (!e.allDay || last > e.start) && { end: stamp(last, !e.allDay) }),
    ...(e.place && { place: e.place }), ...(e.repeat && { repeat: e.repeat }),
    ...(!e.allDay && { warn: [30] }),
  };
}
/** One occurrence of a kept entry, to be changed. */
function toDraft(e: Entry, day = e.start.slice(0, 10)): Draft {
  const on = parse(day)!;
  const [c] = occurrences({ ...e, skip: undefined }, on, day0(on, 1)).filter((x) => x.day === day);
  const start = c?.start ?? parse(e.start)!;
  const allDay = !e.start.includes('T');
  return { title: e.title, start, allDay, ...(c && (e.end || !allDay) && { end: c.end }), ...(e.place && { place: e.place }), ...(e.repeat && { repeat: e.repeat }) };
}

/** What else is at that time, to be told. */
async function clash(e: Draft, id: string): Promise<string> {
  if (e.allDay) return '';
  const end = until(e).getTime();
  const there = (await items(e.start, until(e), { tasks: false })).find((x) => x.id !== id && !x.allDay && !x.off && x.start < end && x.end > e.start.getTime());
  if (!there) return '';
  return ` Um die Zeit hast du schon: ${there.kind === 'lesson' ? 'Schule, ' : ''}${clean(there.title)}, um ${sayClock(new Date(there.start))}.`;
}

/** "Ja, aber um 16 Uhr", "nein, am Samstag": the entry with that changed, or null. */
function changed(e: Draft, said: string): Draft | null {
  const after = bare(said).split(/(?<!\p{L})sondern(?!\p{L})/iu).pop()!;
  const x = after.replace(/^(?:(?:ja|nein|nee|nö|doch|aber|lieber|besser|nicht|mach|es|sag|stattdessen|erst|ach|also|okay|ok)(?!\p{L})[\s,.]*)+/iu, '');
  const w = readWhen(x);
  if (!w || !/^(?:(?:lieber|bitte|erst|machen|eintragen|draus|daraus|besser|schon|doch|uhr)(?!\p{L})[\s,.]*)*$/iu.test(w.rest)) return null;
  const length = e.end && !e.allDay ? e.end.getTime() - e.start.getTime() : 0;
  const lasting = (start: Date, ms: number) => (ms ? new Date(start.getTime() + ms) : undefined);
  if (w.dated && w.timed) return { ...e, start: w.start, end: w.end ?? lasting(w.start, length), allDay: false };
  if (w.timed) {
    const start = new Date(e.start.getFullYear(), e.start.getMonth(), e.start.getDate(), w.start.getHours(), w.start.getMinutes());
    return { ...e, start, end: lasting(start, w.end ? w.end.getTime() - w.start.getTime() : length), allDay: false };
  }
  if (!w.dated) return { ...e, start: day0(e.start), end: undefined, allDay: true }; // "ganztägig"
  if (w.end) return { ...e, start: w.start, end: w.end, allDay: true };
  const start = e.allDay ? w.start : new Date(w.start.getFullYear(), w.start.getMonth(), w.start.getDate(), e.start.getHours(), e.start.getMinutes());
  return { ...e, start, end: e.allDay && e.end ? day0(start, Math.round((e.end.getTime() - e.start.getTime()) / 86_400_000)) : lasting(start, length) };
}

const UNDO = /^(?:(?:nein|nee|nö|ach|doch|bitte)[\s,]+)*(?:(?:mach (?:das )?)?rückgängig(?: machen)?|doch nicht|vergiss (?:es|das)|nicht eintragen|(?:lösche?|entferne?|streiche?) (?:das|ihn|es|den(?: termin)?)(?: wieder)?|nimm (?:das|ihn|es) (?:wieder )?(?:zurück|raus|weg)|das war falsch)(?: bitte)?$/iu;
const MOVE_IT = /^(?:(?:nein|nee|nö)[\s,]+)?(?:verschieb|verschiebe|verleg|verlege|leg|lege|mach) (?:(?:das|ihn|es|den termin) )?(?:(?:doch|lieber) )?(?:auf|zu) /iu;

/**
 * Right after something was written: "rückgängig" takes it back, "nein, um 16 Uhr" changes it, anything else goes its
 * usual way. before: the list as it was.
 */
function follow(said: string, before: Entry[], id: string): Answer {
  const now = agenda.read();
  const ids = new Set([...before, ...now].filter((e) => JSON.stringify(before.find((x) => x.id === e.id)) !== JSON.stringify(now.find((x) => x.id === e.id))).map((e) => e.id));
  const undo = () => own(agenda.save([...agenda.read().filter((e) => !ids.has(e.id)), ...before.filter((e) => ids.has(e.id))]) ? 'Okay, das habe ich rückgängig gemacht.' : FULL);
  const added = !before.some((e) => e.id === id);
  return {
    ...own(said), soft: true,
    next: async (reply) => {
      const q = bare(reply);
      if (UNDO.test(q)) return undo();
      if (added && /^(?:nein|nee|nö|falsch)$/iu.test(q))
        return own('Soll ich den Eintrag wieder entfernen?', async (yes) => (isYes(yes) ? undo() : isNo(yes) ? own('Okay, er bleibt.') : null));
      const e = agenda.read().find((x) => x.id === id);
      const other = e && changed(toDraft(e), reply.replace(MOVE_IT, ''));
      if (!e || !other) return null;
      const was = agenda.read();
      if (!changeEntry(id, e.start.slice(0, 10), { ...e, ...toEntry(other), end: toEntry(other).end, warn: e.warn ?? toEntry(other).warn }, 'all')) return own(FULL);
      return follow(`Geändert: ${clean(other.title)}, ${describe(other)}.${await clash(other, id)}`, was, id);
    },
  };
}

type Kept = { said: string; id?: string; before: Entry[] };
/** Writes it down, at once. id: of the new entry, none when nothing was written. */
export async function write(e: Draft): Promise<Kept> {
  const before = agenda.read();
  const next = toEntry(e);
  const there = before.find((x) => x.title.toLowerCase() === next.title.toLowerCase() && x.start === next.start && x.repeat?.every === next.repeat?.every);
  if (there) return { said: `Das ist schon eingetragen: ${clean(e.title)}, ${describe(e)}.`, before };
  const id = crypto.randomUUID();
  const taken = await clash(e, id);
  if (!agenda.save([...agenda.read(), { ...next, id }])) return { said: FULL, before };
  return { said: `Eingetragen: ${clean(e.title)}, ${describe(e)}.${taken}`, id, before };
}
const put = async (e: Draft): Promise<Answer> => {
  const k = await write(e);
  return k.id ? follow(k.said, k.before, k.id) : own(k.said);
};

/** For what was not said but read (ReadPage): asks before anything is written; only a clear yes adds it. */
export async function askAdd(e: Draft): Promise<Answer> {
  const question = `Soll ich eintragen: ${clean(e.title)}, ${describe(e)}?${await clash(e, '')}`;
  return own(question, async (said) => {
    if (isYes(said) || /^(?:ja[\s,]+)?(?:trag(?:e)? (?:es |das |ihn )?ein|eintragen)$/iu.test(bare(said))) return own((await write(e)).said);
    const other = changed(e, said);
    if (other) return askAdd(other);
    return isNo(said) || /^(?:nein|nee|nö)(?!\p{L})/iu.test(bare(said)) ? own('Okay, ich trage nichts ein.') : null;
  });
}

// ------------------------------------------------------------------- repeating

const COUNT: Record<string, number> = { zweite: 2, zweiten: 2, dritte: 3, dritten: 3, vierte: 4, vierten: 4, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12 };
const NTH = `(?:(${Object.keys(COUNT).join('|')}|\\d{1,2}\\.?) )`;
const WEEKDAY = 'montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag';
const PART = 'früh|morgen|vormittag|mittag|nachmittag|abend|nacht';
const word = (p: string) => new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${p})(?![\p{L}])`, 'giu');
const REPEATS = /(?<!\p{L})(?:jede[nrs]?|alle (?:\d+|zwei|drei|vier|fünf|sechs) (?:tage|wochen|monate|jahre)|wöchentlich|täglich|monatlich|jährlich|(?:mon|diens|donners|frei|sams|sonn)tags|mittwochs)(?!\p{L})/iu;

/** "bis Ende Juni", "bis zum 30. Juni": the last day, and the words without it. */
function lastDay(body: string, now = new Date()): { until?: string; rest: string } {
  const months = MONTHS.join('|');
  let end = null as Date | null;
  const rest = body.replace(new RegExp(String.raw`(?<!\p{L})bis (?:einschließlich |zum |zu )?(?:(?:ende )(?:des |vom |von |diese[sn] )?(jahres|jahr|monats|monat|${months})|(${months})(?!\p{L})|(\d{1,2}\.\s?(?:\d{1,2}\.(?:\d{4}|\d\d)?|(?:${months})(?: \d{4})?)))`, 'iu'), (all, ofEnd, month, day) => {
    const name = ((ofEnd ?? month) as string | undefined)?.toLowerCase();
    if (day) {
      const w = readWhen(`am ${day}`, now);
      end = w?.dated ? w.start : null;
    } else if (name!.startsWith('jahr')) end = new Date(now.getFullYear(), 11, 31);
    else if (name!.startsWith('monat')) end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    else {
      const m = MONTHS.findIndex((x) => x.toLowerCase() === name);
      end = new Date(now.getFullYear() + (m < now.getMonth() ? 1 : 0), m + 1, 0);
    }
    return end ? ' ' : all;
  });
  return { ...(end && { until: stamp(end, false) }), rest };
}

/** "jeden Montag", "alle zwei Wochen dienstags": how often, and the words that are left for the day and the name. */
function repeating(body: string): { repeat?: Repeat; rest: string; several: boolean } {
  if (!REPEATS.test(body)) return { rest: body, several: false };
  let every: Repeat['every'] | undefined, step = 1;
  const days = new Set<string>();
  const often = (e: Repeat['every'], n?: string) => {
    every = e;
    if (n) step = COUNT[n.toLowerCase()] ?? (parseInt(n, 10) || 1);
  };
  const { until, rest: cut } = lastDay(body);
  const rest = cut
    .replace(word(`jede[ns]? (\\d{1,2})\\. (?:des|im) monats?`), (_, d) => (often('month'), `am ${d}.`))
    .replace(word(`(?:alle|jede[nrs]?) ${NTH}?(tage?|wochen?|monate?|jahre?)`), (_, n, unit) =>
      (often(({ t: 'day', w: 'week', m: 'month', j: 'year' } as const)[unit[0].toLowerCase() as 't' | 'w' | 'm' | 'j'], n), ' '))
    .replace(word('täglich|wöchentlich|monatlich|jährlich'), (w) => (often(({ t: 'day', w: 'week', m: 'month', j: 'year' } as const)[w[0].toLowerCase() as 't' | 'w' | 'm' | 'j']), ' '))
    .replace(word(`jeden (${PART})`), (_, p) => (often('day'), `${p.toLowerCase() === 'nacht' ? 'nachts' : p.toLowerCase() === 'früh' ? 'früh' : `${p.toLowerCase()}s`}`))
    .replace(word(`jeden ${NTH}?(${WEEKDAY})(${PART})?`), (_, n, d, p) => (days.add(d.toLowerCase()), often('week', n), p ? `${d} ${p}` : d))
    .replace(word(`(${WEEKDAY})(${PART})?s`), (_, d, p) => (days.add(d.toLowerCase()), (every ??= 'week'), p ? `${d} ${p}` : d));
  const several = days.size > 1 || (days.size === 1 && new RegExp(`(?:und|bis) (?:${WEEKDAY})`, 'iu').test(rest));
  return { ...(every && { repeat: { every, step, ...(until && { until }) } }), rest: every ? rest : body, several };
}

// ------------------------------------------------------------------- understanding
const KEEP = String.raw`(?!.*(?<!\p{L})(?:liste|einkauf\p{L}*|aufgaben?\p{L}*|tagebuch|notiz\p{L}*|erinnerung\p{L}*|notes)(?!\p{L}))`;
const PUT = String.raw`(?:trag|trage|schreib|schreibe|setz|setze|pack|packe|füge|speicher|speichere|leg|lege)`;
const ADD: RegExp[] = [
  new RegExp(String.raw`^${KEEP}(?:trag|trage|notier|notiere)(?: (?:mir|bitte|mal))* (?!dich )(.+?) ein$`, 'iu'),
  /^neue[rn] (?:termin|kalendereintrag)(?![\p{L}])[\s:,]*(.*)$/iu,
  /^(?:kalendereintrag|termin (?:eintragen|anlegen))(?![\p{L}])[\s:,]*(.*)$/iu,
  /^(?:mach|mache|erstell|erstelle|leg|lege|setz|setze|plan|plane|trag|trage)(?: (?:mir|bitte|mal|uns))*(?: (?:einen|nen|ein))?(?: neuen)? (?:termin|kalendereintrag)(?![\p{L}])[\s:,]*(.*?)(?: (?:an|ein))?$/iu,
  // "Mach mir morgen um 10 einen Termin mit Tom"
  /^(?:mach|mache|erstell|erstelle|leg|lege|setz|setze|plan|plane)(?: (?:mir|bitte|mal|uns))* (.+?) (?:einen|nen) (?:neuen )?(?:termin|kalendereintrag)(?![\p{L}])[\s:,]*(.*?)(?: (?:an|ein))?$/iu,
  new RegExp(String.raw`^${PUT}(?: (?:mir|bitte|mal))* (?:in|auf) (?:den|meinen) kalender(?: ein)?(?![\p{L}])(?:[\s:,]+(?:dass ich )?(.*?))?(?: (?:ein|rein))?$`, 'iu'),
  new RegExp(String.raw`^${PUT}(?: (?:mir|bitte|mal))* (.+?) (?:in|zu) (?:den|meinen|meinem|dem) kalender(?: (?:ein|rein|hinzu))?$`, 'iu'),
];
const FORM = /^(?:das|es|ihn|sie|alles|dies\p{L}*)$|(?<!\p{L})(?:hier|feld\p{L}*|formular|tabelle|zeile|spalte|\p{L}*name[ns]?|passwort|\p{L}*adresse|\p{L}*nummer|e-?mail\p{L}*|postleitzahl|code)(?!\p{L})/iu;
/** "Kannst du morgen um 10 Zahnarzt eintragen": needs a time or the word, "eintragen" alone is too little. */
const POLITE = /^(?:kannst|könntest|würdest) du (?:(?:mir|bitte|mal) )*/iu;
const INFINITIVE = new RegExp(String.raw`^${KEEP}(.+?) (?:eintragen|anlegen)$`, 'iu');
/** The name of the appointment, from the words that are left without the time. */
function titleOf(rest: string): string {
  let t = rest.replace(/(?<!\p{L})(?:in|auf|zu) (?:den|meinen|dem|meinem) kalender(?!\p{L})/giu, ' ').replace(/(?<!\p{L})(?:(?:in der )?(?:diese|nächste|kommende)[rn]? woche|(?:am )?wochenende)(?!\p{L})/giu, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:mir|bitte|noch|dass ich|habe|hab)(?!\p{L})[\s,:]*)+/iu, '');
  t = t.replace(/^(?:(?:einen|den|nen|ein) )?(?:neuen )?(?:termin|kalendereintrag)(?!\p{L})[\s:,]*/iu, '')
    .replace(/^(?:(?:namens|genannt|mit dem (?:titel|namen)|für|zum thema)(?!\p{L})[\s:,]*)+/iu, '')
    .replace(/[\s,:]+(?:ein|an|für|am|um)$/iu, '').replace(/^[\s,:.„“"]+|[\s,:.„“"]+$/g, '');
  if (/^(?:mit|bei|beim|zum|zur)(?!\p{L})/iu.test(t)) t = `Termin ${t}`;
  return /^(?:termin|einen?|den|das|es)?$/iu.test(t) ? '' : upper(t).slice(0, 80);
}

/** Asks for what is missing, then writes it down. */
function draft(title: string, when: ReturnType<typeof readWhen>, repeat?: Repeat): Promise<Answer> {
  if (!when && repeat?.every === 'day') when = readWhen('heute');
  if (!when || !(when.dated || when.timed))
    return Promise.resolve(own('An welchem Tag und um wie viel Uhr?', async (said) => {
      const w = readWhen(bare(said));
      if (!w || !(w.dated || w.timed)) return null;
      return draft(title || titleOf(w.rest), w, repeat);
    }));
  if (!title)
    return Promise.resolve(own('Wie soll der Termin heißen?', async (said) => {
      const q = bare(said);
      if (isNo(said) || /\?$/.test(said.trim()) || /^(?:was|wie|wann|wo|wer|warum)(?!\p{L})/iu.test(q)) return null;
      const name = titleOf(q.replace(/^(?:er (?:heißt|soll) |nenn ihn )/iu, ''));
      return name ? draft(name, when, repeat) : null;
    }));
  return put({ title, start: when.start, end: when.end, allDay: when.allDay, repeat });
}

function adding(body: string): Promise<Answer> {
  const r = repeating(body);
  if (r.several) return Promise.resolve(own('Mehrere Wochentage auf einmal kann ich nicht. Sag mir jeden Tag einzeln, zum Beispiel: „Trag jeden Montag um 18 Uhr Training ein“.'));
  const when = readWhen(r.rest);
  // "Trag am 31. April …": there is no such day.
  return draft(titleOf(when ? when.rest : r.rest.replace(/(?<!\p{L})(?:am )?\d{1,2}\.\s?(?:\d{1,2}\.|\p{Lu}\p{Ll}+)(?: \d{4})?/u, ' ')), when, r.repeat);
}

const NEXT = /^(?:wann|was) (?:ist|habe ich|hab ich) (?:denn )?(?:mein|meinen|der|den) nächste[rn]? termin$|^(?:mein )?nächster termin$/iu;
const UPCOMING = /^(?:(?:was sind|zeig(?:e)?(?: mir)?|nenn(?:e)?(?: mir)?) )?meine nächsten termine$/iu;
/** The question with its day taken out. */
const LIST = [
  /^was (?:steht|liegt) (?:(?:denn|so|noch|bei mir|für mich|für) )*an$/iu,
  /^was (?:steht|ist) (?:(?:denn|so|noch|bei mir|für) )*(?:in meinem|im) kalender(?: an)?$/iu,
  /^was (?:habe|hab) ich (?:(?:denn|so|noch|alles|für) )*(?:vor|für termine|an terminen|im kalender)$/iu,
  /^(?:habe|hab) ich (?:(?:denn|noch|irgendwas|irgendwelche|irgendeinen|einen|für) )*(?:termine?|was vor|etwas vor|was im kalender|etwas im kalender|vor)$/iu,
  /^(?:welche|wie viele|was für) termine (?:(?:habe|hab) ich|stehen an|sind)(?: (?:noch|an|für))*$/iu,
  /^(?:zeig|zeige|lies|les|sag|nenn|nenne)(?: (?:mir|bitte|mal|alle))* (?:meine[n]? |die )?termine(?: (?:für|vor|an))*$/iu,
  /^(?:meine )?termine(?: für)?$/iu,
];
const FIND = [
  /^wann (?:habe|hab) ich (?:(?:denn|wieder|das|den|die|meinen|meine|mein|einen|ein) )*(?:nächste[ns]? )?(?:mal )?(.+)$/iu,
  /^wann (?:ist|findet) (?:(?:denn|wieder|der|mein|die|meine|das) )*(?:nächste[r]? )?(.*termin.*?)(?: statt)?$/iu,
];
const PAST = /(?<!\p{L})(?:zuletzt|letzte[ns]? mal|gestern|früher|ge\p{L}+(?:t|en)|zeit|feierabend)$|(?<!\p{L})(?:zuletzt|letzte[ns]? mal)(?!\p{L})/iu;
const SMALL = new Set(['termin', 'termine', 'beim', 'bei', 'mit', 'dem', 'der', 'den', 'zum', 'zur', 'für', 'das', 'die', 'ein', 'eine', 'einen', 'meinem', 'meiner', 'mal', 'wieder', 'nächste', 'nächsten', 'am', 'im', 'in']);
const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && !SMALL.has(w)).map((w) => w.replace(/(?<=.{3})s?termin$/, ''));

// ------------------------------------------------------------------- changing and deleting

const SHOW = /^(?:(?:öffne|zeige?) (?:mir )?(?:(?:den|meinen) )?kalender(?: an)?|(?:(?:den|meinen) )?kalender (?:öffnen|anzeigen|zeigen|aufmachen)|mach (?:mir )?(?:den|meinen) kalender auf)$/iu;
const OTHER = /(?<!\p{L})(?:liste|einkauf\p{L}*|aufgaben?\p{L}*|tagebuch|notiz\p{L}*|erinnerung\p{L}*|notes|chat|nachricht\p{L}*|foto\p{L}*|wecker|timer|routine\p{L}*|datei\p{L}*)(?!\p{L})/iu;
const WORD = /termin|kalender/iu;
const DO = String.raw`(?:(?:mir|bitte|mal) )*`;
const RENAME = [
  new RegExp(String.raw`^(?:nenne?|benenne?) ${DO}(.+?) um (?:in|zu) (.+)$`, 'iu'),
  new RegExp(String.raw`^(?:nenne?|benenne?) ${DO}(.+) in (.+?) um$`, 'iu'),
  new RegExp(String.raw`^(?:nenne?|benenne?) ${DO}(.+?) um$`, 'iu'),
];
const MOVE = new RegExp(String.raw`^(?:verschieb|verschiebe|verleg|verlege|änder|ändere) ${DO}(.+?)(?: (?:auf|zu) (.+))?$`, 'iu');
const DELETE = [
  new RegExp(String.raw`^(?:lösch|lösche|entfern|entferne|streich|streiche) ${DO}(.+?)(?: (?:aus|von) (?:dem|meinem) kalender)?$`, 'iu'),
  /^sage? (.*?) ab$/iu,
  /^(?!(?:wie|kann|warum|was)(?!\p{L}))(.+?) (?:löschen|absagen)$/iu,
  /^(?:kannst|könntest|würdest) du (?:(?:mir|bitte|mal) )*(.+?) (?:löschen|absagen)$/iu,
];
const FILLER = new Set(['termin', 'termine', 'kalender', 'aus', 'vom', 'von', 'des', 'diesen', 'diese', 'meinen', 'mein', 'meine', 'unseren', 'um', 'uhr', 'doch', 'ihn', 'es', 'alle']);

type Target = { want: string[]; day?: Date; time?: Date };
/** "den Zahnarzt-Termin", "Training heute": which one is meant. */
function target(said: string): Target {
  const w = readWhen(said);
  return { want: words(w ? w.rest : said).filter((x) => !FILLER.has(x)), ...(w?.dated && { day: day0(w.start) }), ...(w?.timed && { time: w.start }) };
}
const fits = (text: string, want: string[]) => want.every((w) => text.toLowerCase().includes(w));
type Hit = { entry: Entry; day: string; start: Date };
/** Your entries that are meant, each with its next occurrence (or the one on the day said). */
function hits(t: Target): Hit[] {
  const from = t.day ?? day0(new Date());
  const to = day0(from, t.day ? 1 : YEAR);
  return agenda.read().flatMap((entry) => {
    if (!fits(`${entry.title} ${entry.place ?? ''}`, t.want)) return [];
    const c = occurrences(entry, from, to).find((x) => (!t.day || x.day === stamp(t.day, false)) && (!t.time || (x.start.getHours() === t.time.getHours() && x.start.getMinutes() === t.time.getMinutes())));
    return c ? [{ entry, day: c.day, start: c.start }] : [];
  }).sort((a, b) => a.start.getTime() - b.start.getTime());
}
const known = (said: string) => {
  const t = target(said);
  return !!t.want.length && agenda.read().some((e) => fits(`${e.title} ${e.place ?? ''}`, t.want));
};
const label = (h: Hit) => `${clean(h.entry.title)}, ${sayWhen(h.start, !h.entry.start.includes('T'))}`;
const ORDER = ['erste', 'zweite', 'dritte', 'vierte'];

/** Finds the one that is meant, asks which when there are several, and hands it on. */
async function pick(said: string, sure: boolean, then: (h: Hit, named: boolean) => Promise<Answer>): Promise<Answer | null> {
  const t = target(said);
  if (!t.want.length && /(?<!\p{L})(?:alle|sämtliche)(?!\p{L})/iu.test(said) && !t.day) return own('Alle Termine auf einmal fasse ich nicht an. Sag mir, welchen du meinst.');
  const found = hits(t);
  if (found.length === 1) return then(found[0], !!t.day);
  if (!found.length) {
    const from = t.day ?? day0(new Date());
    const there = await events(from, day0(from, t.day ? 1 : YEAR));
    const other = Array.isArray(there) && (t.want.length || t.day) ? there.find((e) => fits(`${e.title} ${e.place ?? ''}`, t.want)) : undefined;
    if (other) return own(`${clean(other.title)} steht nur in deinem Android-Kalender. Das geht nur in der Kalender-App.`);
    return sure ? own('Ich finde keinen passenden Termin in deinem Kalender.') : null;
  }
  const some = found.slice(0, 4);
  return own(`Welchen meinst du: ${some.map(label).join('. Oder ')}?`, async (reply) => {
    const q = bare(reply).toLowerCase();
    const nth = ORDER.findIndex((o) => new RegExp(`(?<!\\p{L})${o}[nr]?(?!\\p{L})`, 'u').test(q));
    const r = target(q.replace(/^(?:(?:den|die|das|der) )+/, ''));
    const want = r.want.filter((w) => w !== 'am');
    const left = nth >= 0 && some[nth] && !r.day ? [some[nth]]
      : want.length || r.day || r.time ? some.filter((h) => fits(`${h.entry.title} ${h.entry.place ?? ''}`, want) && (!r.day || h.day === stamp(r.day, false)) && (!r.time || h.start.getHours() === r.time.getHours())) : [];
    return left.length === 1 ? then(left[0], !!t.day) : null;
  });
}

const ONE = /(?<!\p{L})(?:nur|diesmal|dieses mal|einmal|den einen|diesen)(?!\p{L})/iu;
const ALL = /(?<!\p{L})(?:alle|immer|alles|serie|ganze)(?!\p{L})/iu;
/** A series: this time only, or every time? */
const scoped = (question: string, then: (s: Scope) => Promise<Answer>): Answer =>
  own(question, async (said) => {
    if (isNo(said) || /(?<!\p{L})(?:nicht|nichts|keine[ns]?)(?!\p{L})/iu.test(said)) return own('Okay, ich lasse alles so.');
    if (ONE.test(said)) return then('one');
    return ALL.test(said) ? then('all') : null;
  });

const remove = (h: Hit): Promise<Answer> => {
  const go = async (scope: Scope) => own(removeEntry(h.entry.id, h.day, scope) ? `Gelöscht: ${scope === 'all' && h.entry.repeat ? `${clean(h.entry.title)}, alle` : label(h)}.` : FULL);
  if (h.entry.repeat) return Promise.resolve(scoped(`${clean(h.entry.title)} wiederholt sich. Soll ich nur diesmal löschen, ${sayWhen(h.start, true)}, oder alle?`, go));
  return Promise.resolve(own(`Soll ich ${label(h)}, wirklich löschen?`, async (said) => {
    if (isYes(said) || /^(?:ja[\s,]+)?(?:bitte )?lösch/iu.test(bare(said))) return go('all');
    return isNo(said) || /^(?:nein|nee|nö)(?!\p{L})/iu.test(bare(said)) ? own('Okay, ich lösche nichts.') : null;
  }));
};

async function move(h: Hit, named: boolean, when: string): Promise<Answer> {
  const old = toDraft(h.entry, h.day);
  const next = changed(old, when.replace(/^den (?=\d)/iu, 'am '));
  const again = () => own('Auf wann soll ich den Termin verschieben?', async (said) => {
    const w = readWhen(bare(said));
    return w ? move(h, named, bare(said).replace(/^(?:auf|zu) /iu, '')) : null;
  });
  if (!next) return again();
  const go = async (scope: Scope) => {
    const before = agenda.read();
    const e = toEntry({ ...next, repeat: scope === 'one' ? undefined : h.entry.repeat });
    const kept = changeEntry(h.entry.id, h.day, { ...h.entry, ...e, end: e.end, repeat: e.repeat, warn: h.entry.warn ?? e.warn }, scope);
    if (!kept) return own(FULL);
    const id = agenda.read().find((x) => !before.some((b) => b.id === x.id))?.id ?? h.entry.id;
    const said = `Verschoben: ${clean(next.title)}, ${describe({ ...next, repeat: scope === 'all' ? h.entry.repeat : undefined })}.`;
    return follow(said + (await clash(next, id)), before, id);
  };
  if (!h.entry.repeat) return go('all');
  if (named) return go('one');
  return scoped(`${clean(h.entry.title)} wiederholt sich. Nur diesmal oder immer?`, go);
}

function rename(h: Hit, name: string): Answer {
  const title = titleOf(name);
  if (!title) return own('Wie soll der Termin heißen?', async (said) => (isNo(said) || !titleOf(bare(said)) ? null : rename(h, bare(said))));
  const before = agenda.read();
  if (!agenda.save(before.map((e) => (e.id === h.entry.id ? { ...e, title } : e)))) return own(FULL);
  return follow(`Der Termin heißt jetzt ${title}.`, before, h.entry.id);
}

type Ask =
  | { do: 'show' } | { do: 'add'; body: string } | { do: 'delete'; what: string; sure: boolean } | { do: 'move'; what: string; when: string; sure: boolean }
  | { do: 'rename'; what: string; name: string; sure: boolean }
  | { do: 'next'; many: boolean } | { do: 'list'; day: ReturnType<typeof parseDay>; q: string } | { do: 'find'; what: string };

function change(q: string): Ask | null {
  if (OTHER.test(q)) return null;
  const sure = WORD.test(q);
  for (const r of RENAME) {
    const m = q.match(r);
    if (m && (sure || known(m[1]))) return { do: 'rename', what: m[1], name: m[2] ?? '', sure };
  }
  const moving = q.match(MOVE);
  // "Verschieb den Zahnarzt auf Freitag": a time to go to, even before we know that there is a Zahnarzt.
  if (moving && (sure || known(moving[1]) || (moving[2] && /^(?:verschieb|verleg)/iu.test(q) && readWhen(moving[2])))) return { do: 'move', what: moving[1], when: moving[2] ?? '', sure };
  for (const r of DELETE) {
    const m = q.match(r);
    if (m && (sure || known(m[1]))) return { do: 'delete', what: m[1], sure };
  }
  // "Den Zahnarzt-Termin morgen verschieben"
  const later = sure && !/^(?:wie|kann|warum|was)(?!\p{L})/iu.test(q) ? q.match(/^(.+?)(?: (?:auf|zu) (.+?))? verschieben$/iu) : null;
  return later ? { do: 'move', what: later[1], when: later[2] ?? '', sure } : null;
}

function understand(said: string): Ask | null {
  const q = bare(said);
  if (SHOW.test(q)) return { do: 'show' };
  const other = change(q);
  if (other) return other;
  for (const r of ADD) {
    const m = q.match(r);
    if (!m) continue;
    const body = m.slice(1).filter(Boolean).join(' ');
    // "Trag meinen Namen ein" is for Pilot, "Schreib in WhatsApp: … in den Kalender" for another app.
    if ((r === ADD[0] && FORM.test(body) && !/termin|kalender/iu.test(body)) || (r === ADD[ADD.length - 1] && elsewhere(body))) continue;
    return { do: 'add', body };
  }
  const please = POLITE.test(q) ? q.replace(POLITE, '').match(INFINITIVE) : null;
  if (please && (readWhen(please[1]) || /termin|kalender/iu.test(please[1]))) return { do: 'add', body: please[1] };
  if (NEXT.test(q) || UPCOMING.test(q)) return { do: 'next', many: UPCOMING.test(q) };
  const day = parseDay(q);
  const left = day ? day.rest : q;
  if (LIST.some((r) => r.test(left))) return { do: 'list', day, q: left };
  for (const r of FIND) {
    const m = q.match(r);
    if (m && !PAST.test(q) && words(m[1]).length && words(m[1]).length <= 4) return { do: 'find', what: m[1] };
  }
  return null;
}

const at = (e: Item) => `${sayWhen(new Date(e.start), e.allDay)}${e.place ? `, ${clean(e.place)}` : ''}`;

export const calendar: Extra = {
  hears: (said) => !!understand(said),
  async answer(said, ctx) {
    const ask = understand(said);
    if (!ask) return null;
    if (ask.do === 'show') return ctx.show('calendar'), own('Hier ist dein Kalender.');
    if (ask.do === 'add') return adding(ask.body);
    if (ask.do === 'delete') return pick(ask.what, ask.sure, (h) => remove(h));
    if (ask.do === 'move') return pick(ask.what, ask.sure, (h, named) => move(h, named, ask.when));
    if (ask.do === 'rename') return pick(ask.what, ask.sure, async (h) => rename(h, ask.name));
    const now = new Date();
    if (ask.do === 'list') {
      // "Habe ich Termine?" without a day: the next week.
      const none = ask.day ?? (/^was (?:steht|liegt)/iu.test(ask.q)
        ? { from: day0(now), to: day0(now, 1), name: 'heute' }
        : { from: day0(now), to: day0(now, 7), name: 'in den nächsten Tagen' });
      // What is over is not coming up; a day that is all past is shown as it was.
      const from = none.from < now && none.to > now ? now : none.from;
      return own(sayDay(await items(from, none.to), from, none.to, none.name));
    }
    const all = await items(now, day0(now, YEAR), { tasks: ask.do === 'find' });
    const coming = all.filter((e) => e.start >= now.getTime() || (e.allDay && e.end > now.getTime()));
    const dates = coming.filter((e) => e.kind !== 'lesson');
    if (ask.do === 'next') {
      if (!dates.length) return own('Im kommenden Jahr steht nichts in deinem Kalender.');
      if (ask.many) return own(`Deine nächsten Termine: ${dates.slice(0, 5).map((e) => `${clean(e.title)}, ${at(e)}`).join('. ')}.`);
      return own(`Dein nächster Termin ist ${clean(dates[0].title)}, ${at(dates[0])}.`);
    }
    const want = words(ask.what);
    const match = (e: Item) => !e.off && fits(`${e.title} ${e.place ?? ''}`, want);
    const found = dates.find(match) ?? coming.find(match);
    if (!found && memoryHits(said).length) return null; // you told Ultron himself once
    if (!found) return own(`${upper(clean(ask.what))} finde ich im kommenden Jahr nicht in deinem Kalender.`);
    return own(`${clean(found.title)}: ${at(found)}.`);
  },
};

// ------------------------------------------------------------------- for the AI (mind.ts)

const OFTEN: [RegExp, Repeat['every'], number][] = [
  [/^(?:täglich|jeden tag)$/iu, 'day', 1], [/^(?:wöchentlich|jede woche)$/iu, 'week', 1], [/^alle (?:2|zwei) wochen$/iu, 'week', 2],
  [/^(?:monatlich|jeden monat)$/iu, 'month', 1], [/^(?:jährlich|jedes jahr)$/iu, 'year', 1],
];
export type Wanted = { titel: string; start: string; ende: string; ort: string; wiederholung: string };
/** What an AI wants entered, checked strictly: a text for the AI when something is off. Only ever adds. */
export async function fromAi(w: Wanted): Promise<{ said: string } | { why: string }> {
  const form = (s: string) => s.trim().replace(' ', 'T');
  const title = w.titel.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  if (!title || title.length > 100) return { why: 'Der Titel fehlt oder ist zu lang.' };
  const start = parse(form(w.start));
  const allDay = !form(w.start).includes('T');
  const now = new Date();
  if (!start || start < day0(now, -1) || start > day0(now, 5 * YEAR)) return { why: 'Start muss ein echtes, kommendes Datum sein: JJJJ-MM-TT oder JJJJ-MM-TTTHH:MM.' };
  let end = w.ende.trim() ? parse(form(w.ende)) : null;
  if (w.ende.trim() && (!end || allDay === form(w.ende).includes('T') || (allDay ? end < start : end <= start) || end.getTime() - start.getTime() > 31 * 86_400_000))
    return { why: 'Ende muss dieselbe Form wie Start haben, danach liegen und höchstens 31 Tage später.' };
  if (end && allDay) end = day0(end, 1);
  let repeat: Repeat | undefined;
  if (w.wiederholung.trim()) {
    const [, how, last] = w.wiederholung.trim().match(/^(.*?)(?:,? bis (\S+))?$/u)!;
    const often = OFTEN.find(([r]) => r.test(how));
    if (!often || (last && (!parse(last) || last.includes('T') || last < stamp(start, false)))) return { why: 'Wiederholung: täglich, wöchentlich, alle 2 Wochen, monatlich oder jährlich, auf Wunsch mit „bis JJJJ-MM-TT“.' };
    repeat = { every: often[1], step: often[2], ...(last && { until: last }) };
  }
  return { said: (await write({ title, start, allDay, ...(end && { end }), ...(w.ort.trim() && { place: w.ort.trim().slice(0, 100) }), ...(repeat && { repeat }) })).said };
}
