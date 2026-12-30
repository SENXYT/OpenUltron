/**
 * German dates and times, without an AI: "morgen um halb vier", "Freitag in einer Woche", "am 3. Januar von 14 bis 16 Uhr".
 * Calendar days are counted, never 24 hours, so a clock change doesn't move anything.
 */
import { nextClock } from '../commands';

export type When = { start: Date; end?: Date; allDay: boolean; rest: string };
/** As When; dated: a day was named; timed: a time of day. allDay with end: the midnight after the last day. */
export type Read = When & { dated: boolean; timed: boolean };

export const DAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

const ONES = ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn'];
const TENS = ['', '', 'zwanzig', 'dreißig', 'vierzig', 'fünfzig'];
const CARD = new Map<string, number>([['ein', 1], ['eine', 1], ['einen', 1], ['einem', 1], ['einer', 1], ['zwo', 2]]);
const ORD = new Map<string, number>();
for (let n = 0; n < 60; n++) {
  const unit = n % 10 === 1 ? 'ein' : ONES[n % 10];
  const word = n < 20 ? ONES[n] : `${n % 10 ? `${unit}und` : ''}${TENS[Math.floor(n / 10)]}`;
  CARD.set(word, n);
  if (n < 1 || n > 31) continue;
  const stem = ({ 1: 'erste', 3: 'dritte', 7: 'siebte', 8: 'achte' } as Record<number, string>)[n] ?? `${word}${n < 20 ? 'te' : 'ste'}`;
  for (const s of n === 7 ? [stem, 'siebente'] : [stem]) for (const end of ['', 'n', 'r', 's']) ORD.set(s + end, n);
}
const any = (words: Iterable<string>) => [...words].sort((a, b) => b.length - a.length).join('|');
const N = String.raw`(?:\d{1,2}|${any(CARD.keys())})`;
const DAYNO = String.raw`(?:\d{1,2}\.?|${any(ORD.keys())})`;
const num = (s: string) => CARD.get(s.toLowerCase()) ?? ORD.get(s.toLowerCase()) ?? parseFloat(s);
const MONTH = `(?:${MONTHS.join('|')}|jänner|feber)`;
const month = (s: string) => (/^jänner$/i.test(s) ? 0 : /^feber$/i.test(s) ? 1 : MONTHS.findIndex((m) => m.toLowerCase() === s.toLowerCase()));
const YEAR = String.raw`(?:\d{4}|zweitausend(?:und)?(?:${any(CARD.keys())})?)`;
const year = (s: string) => (/^\d/.test(s) ? (s.length === 2 ? 2000 + Number(s) : Number(s)) : 2000 + (CARD.get(s.toLowerCase().replace(/^zweitausend(?:und)?/, '')) ?? 0));

const PARTS = 'früh|morgen|vormittag|mittag|nachmittag|abend|nacht';
type Part = 'am' | 'noon' | 'pm' | 'night';
const partOf = (w: string): Part => {
  const p = w.toLowerCase().replace(/s$/, '');
  return p === 'mittag' ? 'noon' : p === 'nachmittag' || p === 'abend' ? 'pm' : p === 'nacht' ? 'night' : 'am';
};
/** The hour a part of the day means when no time was said. */
const HOUR: Record<string, number> = { früh: 8, morgen: 8, vormittag: 10, mittag: 12, nachmittag: 15, abend: 19, nacht: 22 };

const CLOCK = String.raw`(?:mitternacht|halb ${N}|drei ?viertel ${N}|viertel (?:nach|vor) ${N}|${N}(?: minuten)? (?:nach|vor) (?:halb )?${N}|\d{1,2}[:.]\d\d(?: uhr)?|${N} uhr(?: ${N}(?![\p{L}]))?|(?!ein(?:e[nmr]?)?(?!\p{L}))${N})`;
const STRICT = String.raw`(?:mitternacht|halb ${N}|drei ?viertel ${N}|viertel (?:nach|vor) ${N}|\d{1,2}:\d\d(?: uhr)?|\d{1,2}\.\d\d uhr|\d{1,2}\.(?:00|1[3-9]|[2-5]\d)(?![.\d]| ?(?:€|euro|prozent|grad|km|kg|meter|liter))|${N} uhr(?: ${N}(?![\p{L}]))?)`;
type Clock = { h: number; mi: number; fixed: boolean };

/** The hands of the clock, before morning or evening is decided. */
function clock(said: string): Clock | null {
  const t = said.toLowerCase().replace(/ uhr$/, '');
  let m: RegExpMatchArray | null;
  let h: number, mi = 0;
  const around = (hour: number, shift: number) => {
    const all = hour * 60 + shift;
    h = Math.floor(all / 60) || 12;
    mi = ((all % 60) + 60) % 60;
  };
  if (t === 'mitternacht') return { h: 0, mi: 0, fixed: true };
  if ((m = t.match(/^halb (\S+)$/))) around(num(m[1]), -30);
  else if ((m = t.match(/^drei ?viertel (\S+)$/))) around(num(m[1]), -15);
  else if ((m = t.match(/^(\S+)(?: minuten)? (nach|vor) (halb )?(\S+)$/))) {
    const by = m[1] === 'viertel' ? 15 : num(m[1]);
    around(num(m[4]), (m[3] ? -30 : 0) + (m[2] === 'nach' ? by : -by));
  } else if ((m = t.match(/^(\d{1,2})[:.](\d\d)$/) ?? t.match(/^(\S+?)(?: uhr(?: (\S+))?)?$/))) {
    h = num(m[1]);
    mi = m[2] ? num(m[2]) : 0;
  } else return null;
  return h! <= 24 && mi >= 0 && mi < 60 ? { h: h! % 24, mi, fixed: /^0\d/.test(t) || h! > 12 || h! === 0 } : null;
}

/** 1 to 6 is the afternoon for an appointment, unless you say otherwise. */
function hour(c: Clock, part: Part | null): number {
  const h = c.h;
  if (part === 'noon') return h >= 1 && h <= 3 ? h + 12 : h;
  if (part === 'pm') return h >= 1 && h < 12 ? h + 12 : h;
  if (part === 'night') return h === 12 ? 0 : h >= 6 && h < 12 ? h + 12 : h;
  return !part && !c.fixed && h >= 1 && h <= 6 ? h + 12 : h;
}

export const day0 = (d: Date, plus = 0): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus);
const at = (d: Date, h: number, mi: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, mi);
/** null for the 31st of April. */
const dateOf = (y: number, m: number, d: number) => {
  const x = new Date(y, m, d);
  return x.getMonth() === m && x.getDate() === d ? x : null;
};

/** The sentence with what was understood blanked out, so what is left over stays where it was. */
function scanner(said: string) {
  let s = said.replace(/\s+/g, ' ').trim();
  return {
    take(pattern: string, ok: (m: RegExpMatchArray) => boolean = () => true): RegExpMatchArray | null {
      for (const m of s.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${pattern})(?![\p{L}\p{N}])`, 'giu'))) {
        if (!ok(m)) continue;
        s = s.slice(0, m.index) + '\u0001'.repeat(m[0].length) + s.slice(m.index + m[0].length);
        return m;
      }
      return null;
    },
    rest: () =>
      s.replace(/\u0001+/g, ' ').replace(/\s+/g, ' ').replace(/ ([,.;:!?])/g, '$1').replace(/([,;:])(?:\s*[,;:.])+/g, '$1')
        .replace(/^[\s,;:.!?–-]+|[\s,;:.!?–-]+$/g, ''),
  };
}

type Day = (timed: (d: Date) => boolean) => Date | null;

export function readWhen(said: string, now = new Date()): Read | null {
  const s = scanner(said);
  const today = day0(now);
  let day: Day | null = null, until: Date | null = null, part: Part | null = null, partHour: number | null = null;
  let plusDays = 0, plusMonths = 0, later: number | null = null, lasts: number | null = null, bad = false;
  const setPart = (w?: string) => {
    if (!w) return;
    part = partOf(w);
    partHour = HOUR[w.toLowerCase().replace(/s$/, '')];
  };
  /** A day and month: the next such day, or the one in the year said. */
  const yearly = (d: number, m: number, y?: number): Date | null => {
    if (y !== undefined) return dateOf(y, m, d);
    for (let i = 0; i <= 8; i++) {
      const x = dateOf(now.getFullYear() + i, m, d);
      if (x && x >= today) return x;
    }
    return null;
  };
  const fixDay = (x: Date | null) => {
    if (x) day ??= () => x;
    else bad = true;
  };

  const whole = !!s.take('(?:(?:für )?den ganzen tag|ganztägig|ganztags|ganzen tag)');

  // "vom 3. bis 5. Januar"
  let m = s.take(String.raw`(?:(?:vom|von) )?(${DAYNO})(?: (${MONTH}))? bis (?:zum )?(${DAYNO}) (${MONTH})(?: (${YEAR}))?`);
  if (m) {
    const y = m[5] ? year(m[5]) : undefined;
    const last = yearly(num(m[3]), month(m[4]), y);
    let first = last && dateOf(last.getFullYear(), m[2] ? month(m[2]) : last.getMonth(), num(m[1]));
    if (first && first > last!) first = dateOf(first.getFullYear() - 1, first.getMonth(), first.getDate());
    fixDay(first);
    if (first) until = day0(last!, 1);
  }
  // "Montag bis Freitag"
  const NAMES = 'sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag';
  m = s.take(String.raw`(?:(?:von|vom|am) )?(${NAMES}) bis (?:zum )?(${NAMES})`);
  if (m) {
    const [a, b] = [m[1], m[2]].map((n) => DAYS.findIndex((d) => d.toLowerCase() === n.toLowerCase()));
    const first = day0(today, (a - now.getDay() + 7) % 7);
    fixDay(first);
    until = day0(first, ((b - a + 7) % 7) + 1);
  }
  m = s.take(String.raw`(?:(?:für|am|den|zum|ab) )?(?:(?:den|dem) )?(${DAYNO}) ?(${MONTH})(?: (${YEAR}))?`);
  if (m) fixDay(yearly(num(m[1]), month(m[2]), m[3] ? year(m[3]) : undefined));
  // "3.1.", "24.12.2026", "am 3.1"
  const numeric = (a: string, b: string, y?: string) => fixDay(yearly(Number(a), Number(b) - 1, y ? year(y) : undefined));
  m = s.take(String.raw`(?<!(?:um|gegen|von|bis) )(?:(?:für|am|den|zum|ab) )?(\d{1,2})\.(\d{1,2})\.(\d{4}|\d\d)?`, (x) => Number(x[2]) >= 1 && Number(x[2]) <= 12);
  if (m) numeric(m[1], m[2], m[3]);
  else if ((m = s.take(String.raw`am (\d{1,2})\.(\d{1,2})(?! ?uhr)`, (x) => Number(x[2]) >= 1 && Number(x[2]) <= 12))) numeric(m[1], m[2]);
  // "am dritten ersten"
  m = s.take(String.raw`(?:am|den|zum) (${any(ORD.keys())}) (${any(ORD.keys())})`, (x) => num(x[2]) <= 12);
  if (m) fixDay(yearly(num(m[1]), num(m[2]) - 1));

  m = s.take(String.raw`(?<!(?:herrn?|frau) )(?:(?:für|ab) )?(?:(?:am|an) )?(?:(diese[nm]?|kommende[nm]?|nächste[nm]?|übernächste[nm]?) )?(?:(nächste|kommende|übernächste) woche (?:am )?)?(sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend)(?: ?(${PARTS}))?(?: in (${N}|einer) wochen?| (?:in der )?(nächste|kommende|übernächste)n? woche)?`);
  if (m) {
    const [, which, weekBefore, name, p, weeks, weekAfter] = m;
    setPart(p);
    const w = /^sonnabend$/i.test(name) ? 6 : DAYS.findIndex((d) => d.toLowerCase() === name.toLowerCase());
    const delta = (w - now.getDay() + 7) % 7;
    const week = (weekBefore ?? weekAfter)?.toLowerCase();
    day ??= (timed) => {
      if (week) return day0(today, -((now.getDay() + 6) % 7) + (week.startsWith('über') ? 14 : 7) + ((w + 6) % 7));
      if (weeks) return day0(today, (delta || 0) + 7 * num(weeks));
      const k = which?.toLowerCase() ?? '';
      if (k.startsWith('diese')) return day0(today, delta);
      if (k.startsWith('über')) return day0(today, (delta || 7) + 7);
      if (k) return day0(today, delta || 7);
      return day0(today, delta || (timed(today) ? 0 : 7));
    };
  }

  // "heute in einer Woche", "in drei Tagen", "in anderthalb Stunden"
  m = s.take(String.raw`in (${N}|anderthalb|eineinhalb) (halben? )?(viertelstunde|dreiviertelstunde|minuten?|stunden?|tag(?:en)?|wochen?|monat(?:en)?|jahr(?:en)?)(?: und (${N}) minuten)?`);
  if (m) {
    const unit = m[3].toLowerCase();
    let n = /^(?:anderthalb|eineinhalb)$/i.test(m[1]) ? 1.5 : num(m[1]);
    if (m[2]) n = 0.5;
    if (unit.endsWith('viertelstunde')) later = n * (unit.startsWith('drei') ? 45 : 15);
    else if (unit.startsWith('min')) later = n;
    else if (unit.startsWith('st')) later = n * 60 + (m[4] ? num(m[4]) : 0);
    else if (unit.startsWith('t')) plusDays = n;
    else if (unit.startsWith('w')) plusDays = 7 * n;
    else plusMonths = unit.startsWith('m') ? n : 12 * n;
  }

  m = s.take(String.raw`(?:(?:für|ab) )?(?<!(?:guten|jeden|herrn?|frau) )(vorgestern|gestern|heute|übermorgen|morgen)(?: (${PARTS}))?`);
  if (m) {
    const plus = { vorgestern: -2, gestern: -1, heute: 0, morgen: 1, übermorgen: 2 }[m[1].toLowerCase()]!;
    setPart(m[2]);
    day ??= () => day0(today, plus);
  }
  const saidToday = m?.[1].toLowerCase() === 'heute';

  // "am 15." and "am dritten": the next one
  m = s.take(String.raw`(?:(?:für|ab) )?am (?:(\d{1,2})\.(?!\d)|(${any(ORD.keys())}))(?! ?(?:uhr|mal)(?!\p{L}))`);
  if (m && !day) {
    const d = num(m[1] ?? m[2]);
    let x: Date | null = null;
    for (let i = 0; i < 4 && !x; i++) {
      const c = dateOf(now.getFullYear(), now.getMonth() + i, d) ?? (now.getMonth() + i > 11 ? dateOf(now.getFullYear() + 1, now.getMonth() + i - 12, d) : null);
      if (c && c >= today) x = c;
    }
    fixDay(x);
  }

  m = s.take(String.raw`(?:am|gegen) (vormittag|mittag|nachmittag|abend|morgen)|in der (früh|nacht)|zu (mittag)|(morgens|früh|vormittags|mittags|nachmittags|abends|nachts)`);
  if (m) setPart(m[1] ?? m[2] ?? m[3] ?? m[4]);

  m = s.take(String.raw`für (${N}|anderthalb|eine halbe) (stunden?|minuten?)`);
  if (m) {
    const n = m[1].toLowerCase() === 'anderthalb' ? 1.5 : /halbe/i.test(m[1]) ? 0.5 : num(m[1]);
    lasts = n * (m[2].toLowerCase().startsWith('s') ? 60 : 1);
  }

  let from: Clock | null = null, to: Clock | null = null;
  m = s.take(String.raw`(?:(von|zwischen|um|ab) )?(${CLOCK})(?: uhr)?(?: (?:bis|und) | ?[-–] ?)(?:um )?(${CLOCK})(?: uhr)?`, (x) =>
    /^(?:von|zwischen)$/i.test(x[1] ?? '') ? true : !/ und /i.test(x[0]) && /uhr|:|halb|viertel/i.test(x[0]));
  if (m) [from, to] = [clock(m[2]), clock(m[3])];
  else {
    m = s.take(String.raw`(?:um|gegen|ab) (?:(?:ca\.?|etwa|circa|ungefähr) )?(${CLOCK})(?! ?(?:euro|prozent|grad|jahre?)(?!\p{L}))`)
      ?? s.take(String.raw`(?:(?:für|auf) )?(${STRICT})`);
    if (m) from = clock(m[1]);
  }
  if (bad || (m && !from)) return null;

  const dated = !!day || !!plusDays || !!plusMonths || later !== null;
  const timed = !whole && (!!from || partHour !== null || later !== null);
  if (!dated && !timed && !whole) return null;

  let h = 0, mi = 0;
  if (from) [h, mi] = [hour(from, part), from.mi];
  else if (partHour !== null) h = partHour;

  const passed = (d: Date) => timed && at(d, h, mi) > now;
  let date = day ? (day as Day)(passed) : null;
  if (date && (plusDays || plusMonths)) date = new Date(date.getFullYear(), date.getMonth() + plusMonths, date.getDate() + plusDays);
  else if (!date && (plusDays || plusMonths)) date = new Date(today.getFullYear(), today.getMonth() + plusMonths, today.getDate() + plusDays);
  // "heute um 8" in the afternoon is the evening.
  if (from && saidToday && !part && !from.fixed && h >= 7 && h < 12 && date && at(date, h, mi) <= now) h += 12;
  // "heute Nacht um 2" is after midnight.
  if (from && part === 'night' && date && saidToday && h < 6) date = day0(date, 1);

  let start: Date, end: Date | undefined;
  if (later !== null) {
    start = new Date(Math.floor(now.getTime() / 60_000) * 60_000 + later * 60_000);
  } else if (!timed) {
    start = date ?? today;
    if (until) end = until;
  } else {
    // No day named: the next time the clock shows that.
    start = date ? at(date, h, mi) : nextClock(`${h}:${String(mi).padStart(2, '0')}`, now, true)!;
  }
  if (timed && to) {
    end = at(start, hour(to, part), to.mi);
    if (end <= start && to.h < 12 && at(start, to.h + 12, to.mi) > start) end = at(start, to.h + 12, to.mi);
    if (end <= start) end = at(day0(start, 1), part ? hour(to, part) : to.h, to.mi); // over midnight
  } else if (timed && lasts !== null) end = new Date(start.getTime() + lasts * 60_000);
  return { start, ...(end && { end }), allDay: !timed, rest: s.rest(), dated, timed };
}

/** The time in *said*, wherever it stands, and the words left over. null: none, or no such day. */
export function parseWhen(said: string, now = new Date()): When | null {
  const r = readWhen(said, now);
  return r && { start: r.start, ...(r.end && { end: r.end }), allDay: r.allDay, rest: r.rest };
}

/** "am Freitag, 2. Januar", "heute", "morgen" */
function sayDay(d: Date, now: Date): string {
  const near = ['vorgestern', 'gestern', 'heute', 'morgen', 'übermorgen'];
  const away = Math.round((day0(d).getTime() - day0(now).getTime()) / 86_400_000); // round: a day may have 23 hours
  if (Math.abs(away) <= 2) return near[away + 2];
  return `am ${DAYS[d.getDay()]}, ${d.getDate()}. ${MONTHS[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}
export const sayClock = (d: Date): string => `${d.getHours()} Uhr${d.getMinutes() ? ` ${d.getMinutes()}` : ''}`;
export const sayWhen = (d: Date, allDay: boolean, now = new Date()): string => {
  const day = sayDay(d, now);
  return allDay ? day : `${day}${day.includes(',') ? ',' : ''} um ${sayClock(d)}`;
};

/** A stretch of days: from the first midnight up to (not with) *to*. A week is Monday to Sunday, also its past days. */
export function parseDay(said: string, now = new Date()): { from: Date; to: Date; name: string; rest: string } | null {
  const s = scanner(said);
  const today = day0(now), monday = day0(today, -((now.getDay() + 6) % 7));
  const span = (from: Date, to: Date, name: string) => ({ from, to, name, rest: s.rest() });
  let m = s.take(String.raw`(?:(?:für|in) )?(?:der )?(diese[rn]?|nächste[rn]?|kommende[rn]?|letzte[rn]?|vorige[rn]?) woche(?! (?:am )?(?:montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag))`);
  if (m) {
    const k = m[1].toLowerCase();
    const plus = k.startsWith('diese') ? 0 : /^(?:letzte|vorige)/.test(k) ? -7 : 7;
    return span(day0(monday, plus), day0(monday, plus + 7), plus ? (plus < 0 ? 'letzte Woche' : 'nächste Woche') : 'diese Woche');
  }
  m = s.take('(?:(?:für|am|an|übers) )?(?:(diese[sm]|nächste[sn]?|kommende[sn]?) )?wochenende');
  if (m) {
    // On a weekend "nächstes" is the one after.
    const next = /^(?:nächst|kommend)/i.test(m[1] ?? '') && (now.getDay() === 6 || now.getDay() === 0);
    const sat = day0(monday, next ? 12 : 5);
    return span(sat, day0(sat, 2), next ? 'nächstes Wochenende' : 'am Wochenende');
  }
  m = s.take(String.raw`(?:(?:für|in) )?(diese[nm]|nächste[nm]|kommende[nm]) monat`);
  if (m) {
    const plus = m[1].toLowerCase().startsWith('diese') ? 0 : 1;
    return span(new Date(now.getFullYear(), now.getMonth() + plus, 1), new Date(now.getFullYear(), now.getMonth() + plus + 1, 1), plus ? 'nächsten Monat' : 'diesen Monat');
  }
  if (s.take('(?:in )?(?:den )?(?:nächsten|kommenden) (?:paar )?tagen?')) return span(today, day0(today, 7), 'in den nächsten Tagen');
  const r = readWhen(said, now);
  if (!r?.dated) return null;
  // Asked on a Friday, "am Freitag" is today.
  const named = new RegExp(String.raw`(?<![\p{L}])(?:am )?${DAYS[now.getDay()]}(?![\p{L}])(?! in )`, 'iu').test(said) && !/(?:nächste|kommende)/i.test(said) && day0(r.start, -7).getTime() === today.getTime();
  const from = named ? today : day0(r.start);
  const to = r.allDay && r.end && !named ? r.end : day0(from, 1);
  return { from, to, name: sayDay(from, now), rest: r.rest };
}
