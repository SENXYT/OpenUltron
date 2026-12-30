/**
 * The calendar on the tablet (CalendarPlugin.kt): reads it out and, only after your yes, adds an appointment. No AI is
 * involved. Titles and places were written by others: they are only ever read out, never understood as a command.
 */
import { invoke } from '@tauri-apps/api/core';
import { isNo, isYes } from '../notices';
import { onNativePhone } from '../phone';
import { memoryHits } from '../skills';
import { elsewhere } from './tasks';
import { bare, type Answer, type Extra } from './types';
import { DAYS, day0, parseDay, readWhen, sayClock, sayWhen } from './when';

export type Event = { id: string; title: string; start: number; end: number; allDay: boolean; place?: string; calendar?: string };
export type CalendarInfo = { id: string; name: string; account: string; primary: boolean };
type Entry = { title: string; start: Date; end?: Date; allDay: boolean; place?: string };

export const CALENDAR_KEY = 'ultron.phone.calendar';
const YEAR = 366;
const MOST = 6; // events read out at once

const plugin = <T>(command: string, args?: Record<string, unknown>) => invoke<T>(`plugin:ultroncalendar|${command}`, args);
export const calendarState = (): Promise<'ask' | 'ready' | 'none'> =>
  onNativePhone() ? plugin<{ state: 'ask' | 'ready' | 'none' }>('state').then((r) => r.state, () => 'none' as const) : Promise.resolve('none' as const);
/** Android's question, once you have been told what for. true: allowed. */
export const allowCalendar = (): Promise<boolean> => plugin<{ state: string }>('allow').then((r) => r.state === 'ready', () => false);
export const calendars = (): Promise<CalendarInfo[]> => plugin<{ calendars?: CalendarInfo[] }>('calendars').then((r) => r.calendars ?? [], () => []);

/** What lies between, earliest first. It never asks for the permission itself. */
export async function events(from: Date, to: Date): Promise<Event[] | 'ask' | 'none'> {
  if (!onNativePhone()) return 'none';
  try {
    const r = await plugin<{ state: string; events?: Event[] }>('events', { from: from.getTime(), to: to.getTime() });
    if (r.state === 'ask') return 'ask';
    return r.state === 'ready' ? [...(r.events ?? [])].sort((a, b) => a.start - b.start) : 'none';
  } catch {
    return 'none';
  }
}

const clean = (text: string) => text.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, 80) || 'ohne Titel';
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const NONE = 'Auf diesem Gerät finde ich keinen Kalender.';
const DENIED = 'Ohne Erlaubnis geht das nicht. Du kannst es in den Einstellungen unter „Alltag und Extras“ oder in den Android-Einstellungen bei den Berechtigungen von Ultron erlauben.';
const own = (said: string, next?: Answer['next']): Answer => ({ said, own: true, ...(next && { next }) });

/** Without the permission: says what for, and after your yes asks Android and goes on. */
const permit = (then: () => Promise<Answer>): Answer =>
  own('Dafür muss ich deinen Kalender lesen und eintragen dürfen. Soll ich Android danach fragen?', async (said) =>
    isYes(said) ? ((await allowCalendar()) ? then() : own(DENIED)) : null);

/** "heute", "diese Woche" …: the events, to be spoken. */
export function sayEvents(list: Event[], day: string): string {
  if (!list.length) return `${upper(day)} steht nichts in deinem Kalender.`;
  const spread = /Woche|Monat|Tagen/.test(day) || new Set(list.map((e) => day0(new Date(e.start)).getTime())).size > 1;
  const line = (e: Event) => {
    const start = new Date(e.start);
    const date = spread ? `${DAYS[start.getDay()]}, ${start.getDate()}.${start.getMonth() + 1}. ` : '';
    return `${date}${e.allDay ? 'ganztägig' : `um ${sayClock(start)}`}: ${clean(e.title)}${e.place ? `, ${clean(e.place)}` : ''}.`;
  };
  const count = list.length === 1 ? 'einen Termin' : `${list.length} Termine`;
  const more = list.length > MOST ? ` Und ${list.length - MOST} weitere.` : '';
  return `${upper(day)} hast du ${count}. ${list.slice(0, MOST).map((e) => upper(line(e))).join(' ')}${more}`;
}

const until = (e: Entry) => e.end ?? (e.allDay ? day0(e.start, 1) : new Date(e.start.getTime() + 3_600_000));
function describe(e: Entry): string {
  const when = sayWhen(e.start, e.allDay);
  if (!e.end) return `${when}${e.allDay ? ', ganztägig' : ''}`;
  if (!e.allDay) return `${when} bis ${sayClock(e.end)}`;
  const last = day0(e.end, -1);
  return last > e.start ? `${when} bis ${sayWhen(last, true)}` : `${when}, ganztägig`;
}

/** "Ja, aber um 16 Uhr", "nein, am Samstag": the entry with that changed, or null. */
function changed(e: Entry, said: string): Entry | null {
  const after = bare(said).split(/(?<!\p{L})sondern(?!\p{L})/iu).pop()!;
  const x = after.replace(/^(?:(?:ja|nein|nee|nö|doch|aber|lieber|besser|nicht|mach|es|sag|stattdessen|erst|ach|also|okay|ok)(?!\p{L})[\s,.]*)+/iu, '');
  const w = readWhen(x);
  if (!w || !/^(?:(?:lieber|bitte|erst|machen|eintragen|draus|daraus|besser|schon|doch|uhr)(?!\p{L})[\s,.]*)*$/iu.test(w.rest)) return null;
  if (w.dated && w.timed) return { ...e, start: w.start, end: w.end, allDay: false };
  if (w.timed) {
    const start = new Date(e.start.getFullYear(), e.start.getMonth(), e.start.getDate(), w.start.getHours(), w.start.getMinutes());
    const length = w.end ? w.end.getTime() - w.start.getTime() : e.end && !e.allDay ? e.end.getTime() - e.start.getTime() : 0;
    return { ...e, start, end: length ? new Date(start.getTime() + length) : undefined, allDay: false };
  }
  if (!w.dated) return { ...e, start: day0(e.start), end: undefined, allDay: true }; // "ganztägig"
  if (w.end) return { ...e, start: w.start, end: w.end, allDay: true };
  const start = e.allDay ? w.start : new Date(w.start.getFullYear(), w.start.getMonth(), w.start.getDate(), e.start.getHours(), e.start.getMinutes());
  const end = e.end && !e.allDay ? new Date(start.getTime() + e.end.getTime() - e.start.getTime()) : undefined;
  return { ...e, start, end };
}

async function put(e: Entry): Promise<Answer> {
  const r = await plugin<{ state: string; calendar?: string; reminder?: boolean }>('add', {
    title: e.title, start: e.start.getTime(), end: until(e).getTime(), allDay: e.allDay, place: e.place ?? '', calendar: localStorage.getItem(CALENDAR_KEY) ?? '',
  }).catch(() => ({ state: 'failed', calendar: '', reminder: true }));
  if (r.state === 'done')
    return own(`Eingetragen: ${clean(e.title)}, ${describe(e)}.${!e.allDay && r.reminder === false ? ' Die Erinnerung davor hat nicht geklappt.' : ''}`);
  if (r.state === 'ask') return own(DENIED);
  if (r.state === 'locked') return own('Entsperr zuerst das Tablet, dann trage ich es ein.');
  if (r.state === 'none') return own(NO_WRITE);
  return own('Das Eintragen hat nicht geklappt. Schau bitte in deine Kalender-App.');
}
const NO_WRITE = 'Ich finde keinen Kalender, in den ich schreiben darf. Richte in deiner Kalender-App zuerst einen ein.';

/** Asks before anything is written; only a clear yes adds it. */
export async function askAdd(e: Entry): Promise<Answer> {
  const state = await calendarState();
  if (state === 'none') return own(NONE);
  if (state === 'ask') return permit(() => askAdd(e));
  if (!(await calendars()).length) return own(NO_WRITE);
  let taken = '';
  if (!e.allDay) {
    const list = await events(e.start, until(e));
    const there = Array.isArray(list) ? list.find((x) => !x.allDay && x.start < until(e).getTime() && x.end > e.start.getTime()) : undefined;
    if (there) taken = ` Um die Zeit hast du schon: ${clean(there.title)}, um ${sayClock(new Date(there.start))}.`;
  }
  const question = `Soll ich eintragen: ${clean(e.title)}, ${describe(e)}?${taken}`;
  return own(question, async (said) => {
    if (isYes(said) || /^(?:ja[\s,]+)?(?:trag(?:e)? (?:es |das |ihn )?ein|eintragen)$/iu.test(bare(said))) return put(e);
    const other = changed(e, said);
    if (other) return askAdd(other);
    return isNo(said) || /^(?:nein|nee|nö)(?!\p{L})/iu.test(bare(said)) ? own('Okay, ich trage nichts ein.') : null;
  });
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
const CHANGE = [
  /^(?:lösch|lösche|entfern|entferne|streich|streiche|verschieb|verschiebe|änder|ändere)(?![\p{L}]).*(?:termin|kalender)/iu,
  /^sag(?:e)? .*termin.* ab$/iu,
  /^(?!(?:wie|kann|warum|was)(?![\p{L}])).*termin.* (?:löschen|absagen|verschieben)$/iu,
];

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

/** Asks for what is missing, then for your yes. */
function draft(title: string, when: ReturnType<typeof readWhen>): Promise<Answer> {
  if (!when || !(when.dated || when.timed))
    return Promise.resolve(own('An welchem Tag und um wie viel Uhr?', async (said) => {
      const w = readWhen(bare(said));
      if (!w || !(w.dated || w.timed)) return null;
      return draft(title || titleOf(w.rest), w);
    }));
  if (!title)
    return Promise.resolve(own('Wie soll der Termin heißen?', async (said) => {
      const q = bare(said);
      if (isNo(said) || /\?$/.test(said.trim()) || /^(?:was|wie|wann|wo|wer|warum)(?!\p{L})/iu.test(q)) return null;
      const name = titleOf(q.replace(/^(?:er (?:heißt|soll) |nenn ihn )/iu, ''));
      return name ? draft(name, when) : null;
    }));
  return askAdd({ title, start: when.start, end: when.end, allDay: when.allDay });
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

type Ask = { do: 'add'; body: string } | { do: 'change' } | { do: 'next'; many: boolean } | { do: 'list'; day: ReturnType<typeof parseDay>; q: string } | { do: 'find'; what: string };

function understand(said: string): Ask | null {
  const q = bare(said);
  if (CHANGE.some((r) => r.test(q))) return { do: 'change' };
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

/** Reads, or explains why it can't. */
async function read<A extends Answer | null>(from: Date, to: Date, then: (list: Event[]) => A): Promise<Answer | A> {
  const list = await events(from, to);
  if (list === 'none') return own(NONE);
  if (list === 'ask') return permit(async () => (await read(from, to, then)) ?? own('Dazu finde ich nichts.'));
  return then(list);
}
const at = (e: Event) => `${sayWhen(new Date(e.start), e.allDay)}${e.place ? `, ${clean(e.place)}` : ''}`;

export const calendar: Extra = {
  hears: (said) => !!understand(said),
  async answer(said) {
    const ask = understand(said);
    if (!ask) return null;
    if (ask.do === 'change') return own('Termine lösche und ändere ich nicht. Das machst du in deiner Kalender-App: den Termin antippen.');
    if (ask.do === 'add') {
      if (/(?<!\p{L})(?:jede[nrs]?|wöchentlich|täglich|monatlich|jährlich|(?:mon|diens|donners|frei|sams|sonn)tags|mittwochs)(?!\p{L})/iu.test(ask.body)) return own('Termine, die sich wiederholen, kann ich nicht anlegen. Das geht in deiner Kalender-App.');
      const when = readWhen(ask.body);
      // "Trag am 31. April …": there is no such day.
      return draft(titleOf(when ? when.rest : ask.body.replace(/(?<!\p{L})(?:am )?\d{1,2}\.\s?(?:\d{1,2}\.|\p{Lu}\p{Ll}+)(?: \d{4})?/u, ' ')), when);
    }
    const now = new Date();
    if (ask.do === 'list') {
      // "Habe ich Termine?" without a day: the next week.
      const none = ask.day ?? (/^was (?:steht|liegt)/iu.test(ask.q)
        ? { from: day0(now), to: day0(now, 1), name: 'heute' }
        : { from: day0(now), to: day0(now, 7), name: 'in den nächsten Tagen' });
      // What is over is not coming up; a day that is all past is shown as it was.
      const from = none.from < now && none.to > now ? now : none.from;
      return read(from, none.to, (list) => own(sayEvents(list, none.name)));
    }
    return read(now, day0(now, YEAR), (list) => {
      const coming = list.filter((e) => e.start >= now.getTime() || (e.allDay && e.end > now.getTime()));
      if (ask.do === 'next') {
        if (!coming.length) return own('Im kommenden Jahr steht nichts in deinem Kalender.');
        if (ask.many) return own(`Deine nächsten Termine: ${coming.slice(0, 5).map((e) => `${clean(e.title)}, ${at(e)}`).join('. ')}.`);
        return own(`Dein nächster Termin ist ${clean(coming[0].title)}, ${at(coming[0])}.`);
      }
      const want = words(ask.what);
      const found = coming.filter((e) => {
        const text = `${e.title} ${e.place ?? ''}`.toLowerCase();
        return want.every((w) => text.includes(w));
      });
      if (!found.length && memoryHits(said).length) return null; // you told Ultron himself once
      if (!found.length) return own(`${upper(clean(ask.what))} finde ich im kommenden Jahr nicht in deinem Kalender.`);
      return own(`${clean(found[0].title)}: ${at(found[0])}.`);
    });
  },
};
