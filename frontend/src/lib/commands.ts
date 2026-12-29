/**
 * Instant phone commands, understood here without an AI: they work at once, offline and with no key.
 * Each pattern must cover the whole sentence; anything longer goes to the AI or to Pilot.
 * German and English are understood; what Ultron says back is German.
 * Adapted from Vikas Kashyap's Ultron phone app (mobile/src/phone/commands.ts). CommandPlugin.kt does them.
 */
import { invoke } from '@tauri-apps/api/core';
import { brief } from './brief';

export type Command = { action: string; text?: string; number?: number; hour?: number; minute?: number };

/** "7", "7:30 am", "19:05", "noon": the next time the clock shows that. */
export function nextClock(text: string, now: Date, morning = false): Date | null {
  const t = text.trim().toLowerCase().replace(/(\d)\.(\d)/g, '$1:$2').replace(/\./g, '').replace(/\s*o'?clock/, '');
  let h: number, mi = 0, half = '';
  if (t === 'noon' || t === 'midnight') h = t === 'noon' ? 12 : 0;
  else {
    const m = t.match(/^(\d{1,2})(?:[: ](\d{2}))?\s*(am|pm)?$/);
    if (!m) return null;
    h = Number(m[1]);
    mi = Number(m[2] ?? 0);
    half = m[3] ?? '';
    if (h > 23 || mi > 59 || (half && (h < 1 || h > 12))) return null;
    if (half) h = (h % 12) + (half === 'pm' ? 12 : 0);
  }
  // A bare "7" may mean the evening, whichever comes first; "wake me at 7" never does.
  const vague = !half && h >= 1 && h <= 12 && t !== 'noon' && !morning;
  return upcoming(h, mi, now, vague);
}

/** The next moment the clock shows h:mi; *vague*: or twelve hours later, whichever comes first. */
function upcoming(h: number, mi: number, now: Date, vague: boolean): Date | null {
  // Step by calendar day, never by 24 real hours: across a clock change that moves the time by an hour.
  // Each candidate is built fresh from h:mi, so a skipped spring-forward hour does not drift.
  for (let day = 0; day < 3; day++)
    for (const hh of vague ? [h, h + 12] : [h]) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, hh, mi, 0, 0);
      if (at > now) return at;
    }
  return null;
}

const UNIT: Record<string, number> = { s: 1, m: 60, h: 3600 };
const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30 };
const SPAN = String.raw`(\d{1,4}|an?|one|two|three|five|ten|fifteen|twenty|thirty)\s*-?\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)`;
const seconds = (n: string, unit: string) => (WORDS[n.toLowerCase()] ?? Number(n)) * UNIT[unit[0].toLowerCase()];
const CLOCK = String.raw`([\d:. ]+(?:[ap]\.?m\.?)?|noon|midnight)`;
const NAME = String.raw`([\p{L}\p{M}\p{N} .'&+-]{1,40}?)(?: app)?`;
const PIECE = String.raw`(?:(?:the|this|my) )?(?:song|track|music|video|playback|audio)`;

const alarm = (at: Date | null, text = ''): Command | null =>
  at && { action: 'alarm', hour: at.getHours(), minute: at.getMinutes(), text: text.trim() };
// A reminder is an alarm or timer with your words on it: the clock app rings on time, also after a restart.
// ponytail: so it reaches 24 hours ahead; later days need the calendar.
const DAY = 24 * 3600_000;
const remindIn = (what: string, s: number): Command => (s >= 1 && s * 1000 <= DAY ? { action: 'remindin', number: s, text: what.trim() } : { action: 'toofar' });
function remindAt(what: string, clock: string, tomorrow: boolean, now: Date): Command | null {
  // "tomorrow at 9" is its morning; read it from midnight.
  const from = tomorrow ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, -1) : now;
  const at = nextClock(clock, from, tomorrow);
  if (!at) return null;
  return at.getTime() - now.getTime() > DAY ? { action: 'toofar' } : { action: 'remindat', hour: at.getHours(), minute: at.getMinutes(), text: what.trim() };
}
const torch = (how: string): Command => ({ action: 'torch', number: /on|enable/i.test(how) ? 1 : 0 });
const LIGHT = String.raw`(?:the |my )?(?:flash ?light|torch(?: ?light)?)`;

/** Android settings pages, by what people call them. CommandPlugin.kt has the same names. */
const PAGES: Record<string, string> = {
  '': 'main', phone: 'main', wifi: 'wifi', 'wi-fi': 'wifi', bluetooth: 'bluetooth', display: 'display', screen: 'display', sound: 'sound',
  volume: 'sound', battery: 'battery', storage: 'storage', apps: 'apps', app: 'apps', location: 'location', notification: 'notifications', notifications: 'notifications',
};

type Rule = [string, (m: RegExpMatchArray, now: Date) => Command | null];

// ------------------------------------------------------------------- German
// \b only knows a-z, so German patterns lean on spaces and on the whole-sentence anchors.
const ZAHL: Record<string, number> = {
  ein: 1, eins: 1, eine: 1, einen: 1, einer: 1, einem: 1, zwei: 2, zwo: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12,
  dreizehn: 13, vierzehn: 14, fünfzehn: 15, sechzehn: 16, siebzehn: 17, achtzehn: 18, neunzehn: 19, zwanzig: 20, einundzwanzig: 21, zweiundzwanzig: 22, dreiundzwanzig: 23,
  dreißig: 30, dreissig: 30, vierzig: 40, fünfundvierzig: 45, fünfzig: 50, sechzig: 60, neunzig: 90,
};
const WORT = Object.keys(ZAHL).sort((a, b) => b.length - a.length).join('|');
const num = (s: string) => ZAHL[s] ?? Number(s.replace(',', '.'));
const N = String.raw`(?:\d{1,2}|${WORT})`;
const QTY = String.raw`(?:\d{1,4}(?:[.,]5)?|anderthalb|(?:${WORT})(?:einhalb)?)`;
const UNITS = String.raw`(?:sekunden?|sek|minuten?|min|(?:drei ?)?viertelstunde|stunden?|std|tagen?|tage|wochen?)`;
const ONE = String.raw`(?:${QTY}[ -]?)?(?:(?:halben?|halber|viertel) )?${UNITS}`;
const DAUER = String.raw`${ONE}(?: (?:und )?${ONE})*`;

/** "eine Stunde und 20 Minuten", "anderthalb Stunden", "eine halbe Stunde" in seconds, or null. */
function germanSeconds(phrase: string): number | null {
  let rest = phrase.toLowerCase().replace(/-/g, ' ').trim(), sum = 0;
  const part = new RegExp(String.raw`^(?:und )?(?:(${QTY}) ?)?(?:(halben?|halber|viertel) )?(${UNITS})(?= |$) ?`, 'u');
  while (rest) {
    const m = rest.match(part);
    if (!m) return null;
    const [all, q, half, unit] = m;
    let n = q === undefined ? undefined : q === 'anderthalb' ? 1.5 : q.endsWith('einhalb') ? ZAHL[q.slice(0, -7)] + 0.5 : num(q);
    if (half === 'viertel') n = (n ?? 1) * 0.25;
    else if (half) n = n === undefined || n === 1 ? 0.5 : undefined;
    if (unit.endsWith('viertelstunde')) sum += (unit.startsWith('drei') ? 2700 : 900) * (n ?? 1);
    else if (n === undefined || Number.isNaN(n)) return null;
    else sum += n * (unit.startsWith('s') && !unit.startsWith('st') ? 1 : unit.startsWith('m') ? 60 : unit.startsWith('s') ? 3600 : unit.startsWith('t') ? 86400 : 604800);
    rest = rest.slice(all.length);
  }
  return Math.round(sum);
}

const DAYWORD = String.raw`(?:heute|morgen|übermorgen)(?: (?:früh|morgen|vormittag|mittag|nachmittag|abend|nacht))?`;
const PERIOD = String.raw`(?:morgens|früh|vormittags|mittags|nachmittags|abends|nachts|am (?:morgen|vormittag|nachmittag|abend)|in der früh)`;
const CLK = String.raw`(?:mittag|mitternacht|halb ${N}|drei ?viertel ${N}|viertel (?:nach|vor) ${N}|${N}(?: minuten)? (?:nach|vor) (?:halb )?${N}|\d{1,2}[:.]\d\d(?: uhr)?|${N} uhr(?: ${N})?|${N})`;
type Half = '' | 'am' | 'noon' | 'pm' | 'night';
const HALF: Record<string, Half> = {
  morgens: 'am', früh: 'am', morgen: 'am', vormittag: 'am', vormittags: 'am', mittag: 'noon', mittags: 'noon',
  nachmittag: 'pm', nachmittags: 'pm', abend: 'pm', abends: 'pm', nacht: 'night', nachts: 'night',
};

/** "halb acht", "morgen früh um 7", "Viertel vor 8 abends": the next time it is, 'toofar' for the day after tomorrow, or null. */
function germanClock(phrase: string, now: Date, morning: boolean | 'alarm'): { at: Date; tomorrow: boolean } | 'toofar' | null {
  let t = phrase.toLowerCase().replace(/(\d)\.(\d)/g, '$1:$2').replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
  let day = '', half = '' as Half; // set inside take()
  const take = (pattern: string, use: (m: string[]) => void) => {
    t = t.replace(new RegExp(String.raw`(?<![\p{L}])(?:${pattern})(?![\p{L}])`, 'u'), (...m) => (use(m as unknown as string[]), ' ')).replace(/\s+/g, ' ').trim();
  };
  take('am (morgen|vormittag|nachmittag|abend)', (m) => (half = HALF[m[1]]));
  take('(heute|morgen|übermorgen)(?: (früh|morgen|vormittag|mittag|nachmittag|abend|nacht))?', (m) => ((day = m[1]), m[2] && (half = HALF[m[2]])));
  take('in der (früh)|(morgens|früh|vormittags|mittags|nachmittags|abends|nachts)', (m) => (half = HALF[m[1] ?? m[2]]));
  t = t.replace(/^(?:(?:um|auf|für|gegen|zu) )+/, '').trim();
  if (day === 'übermorgen') return 'toofar';

  let h: number, mi = 0, fixed = false;
  let m: RegExpMatchArray | null;
  const is = (p: string) => (m = t.match(new RegExp(`^(?:${p})$`, 'u')));
  // Minutes from midnight, kept on the 12-hour face: "halb eins" is 12:30.
  const around = (hour: number, shift: number) => {
    if (hour < 1 || hour > 24) return false;
    const all = hour * 60 + shift;
    h = Math.floor(all / 60) || 12;
    mi = ((all % 60) + 60) % 60;
    return true;
  };
  if (t === 'mitternacht') [h, fixed, half] = [0, true, ''];
  else if (t === 'mittag' || (!t && half === 'noon')) [h, fixed, half] = [12, true, ''];
  else if (is(String.raw`(\d{1,2}):(\d\d)(?: uhr)?|(${N}) uhr(?: (${N}))?|(${N})`)) {
    const hour = m![1] ?? m![3] ?? m![5];
    h = num(hour);
    mi = num(m![2] ?? m![4] ?? '0');
    fixed = /^0\d/.test(hour);
  } else if (is(`halb (${N})`)) { if (!around(num(m![1]), -30)) return null; }
  else if (is(`drei ?viertel (${N})`)) { if (!around(num(m![1]), -15)) return null; }
  else if (is(`(viertel|${N})(?: minuten)? (nach|vor) (halb )?(${N})`)) {
    const by = m![1] === 'viertel' ? 15 : num(m![1]);
    if (by > 59 || !around(num(m![4]), (m![3] ? -30 : 0) + (m![2] === 'nach' ? by : -by))) return null;
  } else return null;
  if (h! > 23 || mi > 59) return null;
  let hh = h!;
  if (half === 'am') { if (hh >= 12) return null; }
  else if (half === 'noon') { if (hh >= 1 && hh <= 3) hh += 12; else if (hh < 11 || hh > 15) return null; }
  else if (half === 'pm') { if (hh === 0 || hh === 12) return null; if (hh < 12) hh += 12; }
  else if (half === 'night') hh = hh === 12 ? 0 : hh >= 6 && hh < 12 ? hh + 12 : hh;

  const tomorrow = day === 'morgen';
  // "Wecker auf 7 Uhr" is 7 in the morning, also when it is 3 in the afternoon now.
  const vague = !half && !fixed && (!morning || (morning === 'alarm' && (hh === 12 || day === 'heute'))) && !tomorrow && hh >= 1 && hh <= 12;
  const from = tomorrow ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, -1) : now;
  const at = upcoming(hh, mi, from, vague);
  // "heute" and it has passed: better ask than set it for tomorrow.
  if (!at || (day === 'heute' && half !== 'night' && at.getDate() !== now.getDate())) return null;
  return { at, tomorrow };
}

function germanAlarm(phrase: string, now: Date, morning: boolean | 'alarm', text = ''): Command | null {
  const c = germanClock(phrase, now, morning);
  if (!c) return null;
  // The clock app only knows the time of day: a later "tomorrow" would ring today.
  return c === 'toofar' || (c.tomorrow && c.at.getTime() - now.getTime() > DAY) ? { action: 'toofar' } : alarm(c.at, text);
}

/** What to remind of: "an die Wäsche", "daran, Mama anzurufen", "dass ich los muss". */
function reminderText(said: string, pointed: boolean): string | null {
  const daran = said.match(/^(?:daran|dran),? +(.+)$/i);
  const x = (daran?.[1] ?? said).trim();
  const an = x.match(/^(an|ans) (.+)$/i);
  if (an) return an[1].toLowerCase() === 'ans' ? `das ${an[2]}` : an[2];
  return daran || pointed || /^dass /i.test(x) || /(?: zu |\p{L}zu)\p{L}+n$/iu.test(x) ? x : null;
}

/** What follows "erinnere mich": when and what, in either order. */
function germanReminder(rest: string, now: Date): Command | null {
  const when = String.raw`(in ${DAUER}|(?:${DAYWORD},? )?(?:um|gegen) ${CLK}(?: ${PERIOD})?(?: ${DAYWORD})?)`;
  const first = rest.match(new RegExp(String.raw`^(?:(daran|dran),? )?${when},? (.+)$`, 'iu'));
  const last = first ? null : rest.match(new RegExp(String.raw`^(.+?),? ${when}$`, 'iu'));
  if (!first && !last) return null;
  const time = (first?.[2] ?? last![2]).toLowerCase();
  const what = reminderText(first?.[3] ?? last![1], !!first?.[1]);
  if (!what || what.length < 2 || what.length > 100) return null;
  if (time.startsWith('in ')) {
    const s = germanSeconds(time.slice(3));
    return s === null ? null : remindIn(what, s);
  }
  const c = germanClock(time, now, false);
  if (!c) return null;
  if (c === 'toofar' || c.at.getTime() - now.getTime() > DAY) return { action: 'toofar' };
  return { action: 'remindat', hour: c.at.getHours(), minute: c.at.getMinutes(), text: what.trim() };
}

/** Little words between the verb and the rest: "stell mir mal bitte einen Timer". */
const F = String.raw`(?:(?:mir|uns|mal|bitte|doch|eben|kurz|schnell|jetzt|für mich) )*`;
const verb = (v: string) => String.raw`(?:(?:${v}) ${F})`;
const SET = 'stell|stelle|starte|start|setz|setze|mach|mache|erstell|erstelle';
const INF = String.raw`(?: ${F}(?:stellen|starten|setzen|machen|erstellen))?`;
const TRACK = '(?:lied|song|titel|video|stück)';
const PLAYING = '(?:die |das )?(?:musik|wiedergabe|lied|song|video)';
/** Pages by their German names, onto CommandPlugin.kt's. */
const SEITEN: Record<string, string> = {
  '': 'main', tablet: 'main', handy: 'main', geräte: 'main', wlan: 'wifi', 'wi-fi': 'wifi', wifi: 'wifi', bluetooth: 'bluetooth', display: 'display', bildschirm: 'display', anzeige: 'display',
  ton: 'sound', klang: 'sound', sound: 'sound', lautstärke: 'sound', akku: 'battery', batterie: 'battery', speicher: 'storage', app: 'apps', apps: 'apps', standort: 'location',
  benachrichtigung: 'notifications', benachrichtigungs: 'notifications',
};
/** An app's name as said, without "die App" or "-App"; null when it is a sentence about something. */
function openApp(said: string): Command | null {
  const name = said.replace(/^(?:(?:die|das|den|der|meine?n?) )?(?:app )?/i, '').replace(/[ -]app$/i, '').trim();
  const no = /^(?:wie|was|warum|wieso|wann|wo|wer|ich|du|er|sie|es|man|das|kann|soll|sollte|möchte|will|darf|muss|ein|eine|einen|neu|neue|neuen)(?= |$)/i;
  return !name || no.test(name) || name.split(/\s+/).length > 4 || name.length > 40 ? null : { action: 'open', text: name };
}
const APP = String.raw`([\p{L}\p{M}\p{N} .'&+-]{1,50}?)`;
const call = (n: string): Command => ({ action: 'call', text: n.replace(/[^\d+]/g, '') });
const NUMBER = String.raw`(\+?[\d ()\/-]{3,20}?)`;

const GERMAN: Rule[] = [
  [String.raw`pausiere?(?: ${PLAYING})?|(?:stopp?|stoppe|halte?) ${F}${PLAYING}(?: an)?|${PLAYING} ${F}(?:aus|stopp?|pause|anhalten|pausieren|stoppen|ausmachen|ausschalten)|${verb('mach|mache|schalte?')}(?:die )?(?:musik|wiedergabe) (?:aus|pause)`, () => ({ action: 'pause' })],
  [String.raw`weiter|${verb('spiel|spiele')}weiter|weiterspielen|(?:die )?(?:musik|wiedergabe) ${F}(?:weiter|an|fortsetzen|starten|weiterspielen|anmachen)|${verb('mach|mache|schalte?')}(?:die )?musik (?:an|weiter)|${verb('spiel|spiele|starte')}(?:(?:etwas|die|meine) )?musik(?: ab)?|(?:die |meine )?musik ${F}(?:ab)?spielen`, () => ({ action: 'play' })],
  [String.raw`(?:(?:${verb('spiel|spiele|geh|spring')})?(?:zum )?(?:das |der |den )?nächste[rsn]? ${TRACK}|nächstes|${TRACK} überspringen|(?:überspringen|überspringe?)(?: (?:das|den|dieses|diesen))?(?: ${TRACK})?)`, () => ({ action: 'next' })],
  [String.raw`(?:(?:${verb('spiel|spiele|geh')})?(?:zurück )?(?:zum )?(?:das |der |den )?(?:vorherige|vorige|letzte)[rsn]? ${TRACK}|(?:ein )?${TRACK} zurück)`, () => ({ action: 'previous' })],
  [String.raw`(?:${verb('mach|mache|stell|stelle|dreh|drehe')})?(?:(?:die musik|die lautstärke|den ton|das|es) )?${F}(?:(?:etwas|ein bisschen|ein wenig|noch) )?(lauter|leiser)(?: (?:machen|stellen|drehen))?`, (m) => ({ action: m[1].toLowerCase() === 'lauter' ? 'louder' : 'quieter' })],
  [String.raw`(?:${verb('stell|stelle|setz|setze|mach|mache|dreh|drehe')})?(?:die )?lautstärke (?:auf |bei )?(\d{1,3}|${WORT}|hundert)(?: ?(?:%|prozent))?${INF}`, (m) => {
    const n = m[1].toLowerCase() === 'hundert' ? 100 : num(m[1].toLowerCase());
    return n <= 100 ? { action: 'volume', number: n } : null;
  }],
  [String.raw`stumm|ton aus|stummschalten|${verb('mach|mache|schalte?|stell|stelle')}(?:(?:das|den ton|die musik|das tablet|das handy) )?(?:stumm|lautlos)|${verb('mach|mache|schalte?')}(?:den )?ton aus|(?:(?:das tablet|den ton) )?(?:stumm ?schalten|stumm ?stellen|stumm machen)`, () => ({ action: 'volume', number: 0 })],
  [String.raw`(?:${verb('mach|mache|schalt|schalte|knips|knipse')})?(?:(?:die|meine) )?taschenlampe ${F}(an|ein|aus)(?: ?(?:machen|schalten|knipsen))?|${verb('starte|aktiviere|deaktiviere')}(?:die )?taschenlampe`, (m) => ({ action: 'torch', number: (m[1] ? m[1].toLowerCase() !== 'aus' : !/^deaktiviere/i.test(m[0])) ? 1 : 0 })],
  [String.raw`(?:${verb(SET)})?(?:(?:einen|den|nen) )?timer (?:(?:auf|für|von|über) )?(${DAUER})${INF}|(?:${verb(SET)})?(?:(?:einen|ein|den|nen) )?(${DAUER})[ -]?timer${INF}`, (m) => {
    const s = germanSeconds(m[1] ?? m[2]);
    return s !== null && s >= 1 && s <= 86400 ? { action: 'timer', number: s } : null;
  }],
  [String.raw`(?:${verb(SET)})?(?:(?:für )?(${DAYWORD}) )?(?:(?:einen|den|meinen|nen) )?wecker (?:(${DAYWORD}) )?(.+?)(?: (?:namens|genannt|mit dem namen) (.{1,60}?))?${INF}`, (m, now) => germanAlarm(`${m[1] ?? m[2] ?? ''} ${m[3]}`, now, 'alarm', m[4])],
  [String.raw`(?:weck|wecke) ${F}mich ${F}(.+)|mich ${F}(.+?) wecken`, (m, now) => germanAlarm(m[1] ?? m[2], now, true, 'Aufstehen')],
  [String.raw`(?:erinnere|erinner) ${F}mich ${F}(.+)`, (m, now) => germanReminder(m[1], now)],
  [String.raw`wie (?:voll|geladen) ist (?:der|mein) akku|(?:(?:wie (?:ist|steht) |zeig (?:mir )?)(?:der|den|mein|meinen) )?(?:akku|akkustand|akku-stand|ladestand|batteriestand)|wie ?viele? (?:prozent )?(?:akku|batterie) (?:habe ich|hab ich|hat (?:das|mein) (?:tablet|handy)|ist)(?: noch)?(?: (?:übrig|drin))?|wie ?viel (?:akku|batterie) (?:ist )?noch(?: (?:übrig|da|drin))?`, () => ({ action: 'battery' })],
  [String.raw`(?:${verb('öffne|zeig|zeige|starte|geh zu|geh in')}(?:(?:die|den) )?(?:([\p{L}-]+?)[ -]?)?einstellungen(?: (?:an|auf))?|(?:(?:die|den) )?(?:([\p{L}-]+?)[ -]?)?einstellungen ${F}(?:öffnen|anzeigen|aufmachen)|mach ${F}(?:die )?(?:([\p{L}-]+?)[ -]?)?einstellungen auf)`, (m) => {
    const page = SEITEN[(m[1] ?? m[2] ?? m[3] ?? '').toLowerCase()];
    return page ? { action: 'settings', text: page } : null;
  }],
  [String.raw`(?:ruf|rufe) ${F}(?:(?:die )?nummer )?${NUMBER} an|(?:wähl|wähle) ${F}(?:(?:die )?nummer )?${NUMBER}|(?:(?:die )?nummer )?${NUMBER} (?:anrufen|wählen)`, (m) => call(m[1] ?? m[2] ?? m[3])],
  [String.raw`(?!(?:die|das|den|etwas|was|es|ein|eine|einen|musik|wie|wo|wann|warum|wer|womit|kann|kannst|können|darf|soll|man|ich|du|ob|welche\p{L}*)(?: |$))(.{2,80}?) ${F}abspielen`, (m) => ({ action: 'playthis', text: m[1] })],
  [String.raw`(?:spiel|spiele) ${F}(?!(?:(?:mir|uns|ein|eine|einen|das|die|den|etwas|was|noch)\s+)*(?:spiele?|quiz|schach|karten|musik|lied|song|video|etwas|was|irgendwas|es|das|noch|mit|ab)?$)(?!(?:mit|gegen|sind|ist|und|oder|machen|keine|für|des|der|zu|auf|im|in|am|ohne|wie|als)(?: |$))(?!.*(?<!\p{L})(?:spiel|quiz|schach|mit mir|mit uns|und dann))(.{2,80}?)(?: ab)?`, (m) => {
    const what = m[1].replace(/^(?:(?:das|den|die|ein|etwas|was) )?(?:(?:lied|song|titel|video|musik) (?:von )?|(?<=^(?:etwas|was) )von )/i, '').trim();
    const on = what.match(/^(.{2,}) (?:auf|bei|in|mit) (youtube|spotify)$/i);
    return what.split(/\s+/).length > 10 ? null : { action: 'playthis', text: on ? on[1] : what };
  }],
  [String.raw`(?:(?:${verb('gib|lies|les|sag|erzähl|erzähle|zeig|zeige|starte')})?(?:(?:mein|meinen|das|den|ein) )?(?:guten[ -]morgen[ -])?(?:morgen[ -]?briefing|tages[ -]?überblick|briefing)(?: (?:vor|geben|vorlesen))?(?: (?:für|in) (?!(?:.* )?(?:mein\p{L}*|mich|mir|der|die|das|dem|heute|morgen|kurz\p{L}*|sätzen|satz|worten|englisch|deutsch)(?: |$))([\p{L}\p{M} .'-]{2,50}?))?(?: (?:vor|vorlesen))?)`, (m) => ({ action: 'brief', text: (m[1] ?? '').trim() })],
  // Last, as below: only when the tablet really has such an app.
  [String.raw`(?:öffne|starte) ${F}(?!(?:ein|eine|einen) )${APP}`, (m) => openApp(m[1])],
  [String.raw`(?:mach|mache) ${F}${APP} auf|geh ${F}(?:auf|zu) ${APP}|${APP} ${F}(?:öffnen|starten|aufmachen)`, (m) => openApp(m[1] ?? m[2] ?? m[3])],
];

const RULES: Rule[] = [
  [`(?:pause|stop|halt)(?: playing)? ${PIECE}|pause|stop playing`, () => ({ action: 'pause' })],
  [`(?:resume|continue|unpause)(?: playing)? ${PIECE}|play (?:some |the |my )?music`, () => ({ action: 'play' })],
  ['(?:(?:play|skip to|go to) )?(?:the )?next (?:song|track|video)|skip (?:this |the )?(?:song|track|video)', () => ({ action: 'next' })],
  ['(?:(?:play|go (?:back )?to) )?(?:the )?(?:previous|last) (?:song|track|video)', () => ({ action: 'previous' })],
  ['(?:turn )?(?:the )?volume (up|down)|turn (up|down) (?:the )?volume|(?:make it |play it )?(louder|quieter)', (m) => ({ action: /up|louder/i.test(m[1] ?? m[2] ?? m[3]) ? 'louder' : 'quieter' })],
  ['(?:set (?:the |my )?|turn (?:the |my )?)?volume (?:to |at )?(\\d{1,3})\\s*(?:%|percent)?', (m) => (Number(m[1]) <= 100 ? { action: 'volume', number: Number(m[1]) } : null)],
  ['mute(?: (?:the )?(?:sound|volume|music|phone))?', () => ({ action: 'volume', number: 0 })],
  [`(?:turn|switch) (on|off) ${LIGHT}|(enable|disable) ${LIGHT}|(?:turn |switch )?${LIGHT} (on|off)`, (m) => torch(m[1] ?? m[2] ?? m[3])],
  [`(?:set|create|make) (?:an |my )?alarm (?:for |at )?${CLOCK}(?: (?:called|named|for|to) (.{1,60}))?`, (m, now) => alarm(nextClock(m[1], now), m[2])],
  [`wake me(?: up)? at ${CLOCK}`, (m, now) => alarm(nextClock(m[1], now, true), 'Wake up')],
  [
    `(?:(?:set|start) (?:a |an )?)?(?:timer (?:for |of )?${SPAN}|${SPAN} timer)`,
    (m) => {
      const s = seconds(m[1] ?? m[3], m[2] ?? m[4]);
      return s >= 1 && s <= 86400 ? { action: 'timer', number: s } : null;
    },
  ],
  [`remind me (?:in|after) ${SPAN} (?:to|about|that) (.{2,100})`, (m) => remindIn(m[3], seconds(m[1], m[2]))],
  [`remind me (?:to|about|that) (.{2,100}?) (?:in|after) ${SPAN}`, (m) => remindIn(m[1], seconds(m[2], m[3]))],
  [`remind me (tomorrow )?at ${CLOCK}( tomorrow)? (?:to|about|that) (.{2,100})`, (m, now) => remindAt(m[4], m[2], !!(m[1] || m[3]), now)],
  [`remind me (tomorrow )?(?:to|about|that) (.{2,100}?)( tomorrow)? at ${CLOCK}( tomorrow)?`, (m, now) => remindAt(m[2], m[4], !!(m[1] || m[3] || m[5]), now)],
  ["what(?:'?s| is) (?:my |the )?battery(?: level| status| percentage)?|how much battery (?:do i have|is left)(?: left)?|(?:my )?battery (?:level|status|percentage)", () => ({ action: 'battery' })],
  ['(?:open|show|go to) (?:the |my )?(?:([\\p{L}-]+) )?settings', (m) => {
    const page = PAGES[(m[1] ?? '').toLowerCase()];
    return page ? { action: 'settings', text: page } : null;
  }],
  // "for Pune" is a city; "in Hindi" and "in two sentences" say how, and that is for the AI.
  [`(?:(?:give|read|tell) me |what(?:'?s| is) |start |read )?(?:(?:my|the|a|today'?s) )?(?:morning|daily) brief(?:ing)?(?: (?:for|in) (?!(?:english|hindi|hinglish|spanish|portuguese|german|french|russian|korean|chinese)$)(?!.*\\b(?:sentences?|words?|minutes?|seconds?|short|detail|my|me|the|today|tomorrow)\\b)([\\p{L}\\p{M} .'-]{2,50}))?|brief me`, (m) => ({ action: 'brief', text: (m[1] ?? '').trim() })],
  // A number only: names need the contacts permission, which comes later.
  ['(?:call|dial|phone) (\\+?[\\d ()-]{3,20})', (m) => ({ action: 'call', text: m[1].replace(/[^\d+]/g, '') })],
  ['play (?!(?:me |a |an |the |some |any |my )*(?:games?|quiz|chess|cards|trivia|music|songs?|videos?|something|anything|along|with|it|that|this|them|one|store)$)(?!.*\\b(?:game|quiz|chess|with me|and then)\\b)(.{2,80})', (m) => {
    const what = m[1].replace(/^(?:me )?(?:(?:a|the|this|some) )?(?:(?:song|track|video)s? (?:called|named|of|by) )?/i, '').trim();
    const on = what.match(/^(.{2,}) (?:on|in|with) (youtube|spotify)$/i);
    return what.split(/\s+/).length > 10 ? null : { action: 'playthis', text: on ? on[1] : what };
  }],
  // Last, and only when the phone really has such an app: "open the door" goes to the AI.
  [`(?:open|launch|start) (?:the |my )?${NAME}`, (m) => ({ action: 'open', text: m[1].trim() })],
];

// Not \W: that also strips Hindi letters and vowel signs.
const FILLER = /^[^\p{L}\p{M}\p{N}+]*((hey|ok|okay|hallo)[\s,]+)?(ultron[\s,.!]+)?((please|can you|could you|bitte|(kannst|könntest|würdest) du( mir)?|mal|eben)[\s,]+)*|([\s,]+(please|ultron|sir|bitte|mal|doch|danke|für mich))*[^\p{L}\p{M}\p{N}%]*$/giu;
// German puts it before the closing word too: "YouTube auf dem Tablet öffnen".
const ON_PHONE = /\s+(?:(?:on|in) (?:my |the |this )?(?:phone|mobile|tablet)$|(?:hier )?auf (?:dem|diesem|meinem) (?:tablet|handy|gerät)(?=$| (?:auf|an|aus|öffnen|starten|stellen)$))/i;

/** "kannst du mich um 7 daran erinnern, …" ends on the verb: put it where the rules look for it. */
const reorder = (text: string) =>
  text.replace(/^mich (.*?) ?(?:(?:daran|dran) )?erinnern(?:,? (.+))?$/i, (_, a: string, b?: string) => `erinnere mich ${a.replace(/ (?:daran|dran)$/i, '')}${b ? ` daran, ${b}` : ''}`);

/** The command *said* is, or null when it is for the AI. *linked*: the PC does these, unless you say "on my phone". */
export function parseCommand(said: string, linked = false, now = new Date()): Command | null {
  const words = said.trim().replace(FILLER, '');
  if (linked && !ON_PHONE.test(words)) return null;
  const text = reorder(words.replace(ON_PHONE, '').trim());
  for (const [pattern, act] of [...GERMAN, ...RULES]) {
    const m = text.match(new RegExp(`^(?:${pattern})$`, 'iu'));
    const command = m && act(m, now);
    if (command) return command;
  }
  return null;
}

/** Does it. What Ultron says, or null when the phone can't (no such app): then the AI gets the sentence. */
export const runCommand = (c: Command): Promise<string | null> =>
  c.action === 'brief' ? brief(c.text ?? '') :
  c.action === 'toofar' ? Promise.resolve('Das geht zurzeit nur bis zu 24 Stunden im Voraus.') :
  invoke<{ said?: string }>('plugin:ultroncommand|run', c).then((r) => r.said || null, () => null);
