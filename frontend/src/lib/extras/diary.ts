/**
 * Your diary by voice. Saving and reading need no AI; only the summary of a week asks Gemma on the tablet. Nothing of it
 * goes online or into a log, and every answer is yours alone.
 */
import { DEVICE } from '../device';
import { isNo, isYes } from '../notices';
import { deleteEntry, loadEntries, putEntry, type Entry } from './diaryStore';
import { bare, type Answer, type Ctx, type Extra } from './types';
import { DAYS, day0, MONTHS, parseDay, sayClock } from './when';

const own = (said: string, next?: Answer['next']): Answer => ({ said, own: true, ...(next && { next }) });
export const NOT_SAVED = 'Das konnte ich nicht speichern. Ist der Speicher voll?';
const NOT_READ = 'Ich komme gerade nicht an dein Tagebuch.';
const MOST = 10; // entries read out at once
const LONG = 1500; // and letters

/** "heute", "gestern", "am Montag, 28. Dezember" */
export function dayName(at: number, now = new Date()): string {
  const d = new Date(at);
  const away = Math.round((day0(now).getTime() - day0(d).getTime()) / 86_400_000);
  return ['heute', 'gestern', 'vorgestern'][away] ?? `am ${DAYS[d.getDay()]}, ${d.getDate()}. ${MONTHS[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}
const upper = (s: string) => s.charAt(0).toLocaleUpperCase('de') + s.slice(1);
const sentence = (s: string) => upper(s.trim()) + (/[.!?…]$/.test(s.trim()) ? '' : '.');
export const entryText = (said: string): string => sentence(said.replace(/\s+/g, ' ').replace(/^[\s,:.–-]+/, ''));

export const newEntry = (text: string, at = Date.now()): Entry => ({ id: crypto.randomUUID(), at, text });
const save = (e: Entry) => putEntry(e).then(() => true, () => false);

// ------------------------------------------------------------------- understanding

const LEAD = /^(?:(?:hey|ok|okay|hallo)[\s,]+)?(?:ultron[\s,.!:]+)?(?:(?:bitte|mal|also|und|jetzt|dann)[\s,]+)*/iu;
/** What stands before the words for the diary. */
const HEADS = [
  /^(?:(?:neuer )?tagebuch(?:eintrag|notiz)?|neuer eintrag (?:ins|im|fürs) tagebuch|mein tagebuch|(?:ins|fürs) tagebuch)\s*[:,.](?=\s*\S)/iu,
  /^liebes tagebuch(?=[\s,:.!]+\S)/iu,
  /^tagebuch(?:eintrag)?(?= (?:heute|heut|gestern|ich) (?!.*(?:vorlesen|öffnen|anzeigen|zeigen|löschen)\W*$))/iu,
  /^(?:schreib|schreibe|notier|notiere|trag|trage|speicher|speichere)(?: (?:mir|bitte|mal|das|folgendes|auf))* (?:in|ins)(?: (?:mein|das|meinem|dem))? tagebuch(?: (?:ein|rein))?(?=$|[\s:,.!])/iu,
];
const START = /^(?:(?:ich (?:will|möchte) )?(?:einen )?(?:neue[rn]? )?tagebucheintrag(?: (?:machen|schreiben|anlegen))?|(?:mach|mache|erstell|erstelle|leg|lege|starte)(?: (?:mir|bitte|mal))* (?:einen )?(?:neuen )?tagebucheintrag(?: an)?|neuer eintrag (?:ins|im|fürs) tagebuch|(?:ich (?:will|möchte) )?(?:etwas |was )?(?:ins |in (?:mein )?)tagebuch schreiben|liebes tagebuch)$/iu;
const SHOW = /^(?:(?:öffne|zeig|zeige|starte)(?: (?:mir|bitte|mal))* (?:(?:mein|das) )?tagebuch(?: (?:an|auf))?|(?:mein )?tagebuch(?: (?:öffnen|anzeigen|zeigen))?)$/iu;
const READ = /^(?:(?:lies|les|lese|zeig|zeige)(?!\p{L}).*tagebuch|was (?:habe|hab|hatte) ich(?!\p{L}).*tagebuch.*(?:geschrieben|eingetragen|notiert)$|was (?:habe|hab|hatte) ich .*(?:geschrieben|eingetragen|notiert) .*tagebuch|was steht .*(?:mein\p{L}*|im) tagebuch|(?:mein )?tagebuch(?: \p{L}+)* (?:vorlesen|lesen)$)/iu;
const SUM = /^(?:(?:fass|fasse)(?!\p{L}).*tagebuch.*zusammen|zusammenfassung .*tagebuch.*)$/iu;
const DROP = /^(?:(?:lösch|lösche|entfern|entferne|streich|streiche)(?!\p{L}).*tagebuch.*|(?:den|mein\p{L}*|alle|das|tagebuch)(?!\p{L}).*(?:tagebuch.*)?löschen)$/iu;
/** Words that may stand around these: anything else means it is another diary, or another matter. */
const FILLER = /(?<!\p{L})(?:lies|les|lese|zeig|zeige|fass|fasse|zusammen|zusammenfassung|was|habe|hab|hatte|ich|steht|geschrieben|eingetragen|notiert|vorlesen|lesen|vor|mir|bitte|mal|noch|einmal|alles|alle|so|aus|in|ins|im|am|von|vom|für|über|an|das|die|der|den|dem|mein\p{L}*|meine woche|woche|dieser|diese|tagebuch(?:s|es)?|tagebucheintr\p{L}*|eintrag|einträge|letzte[nmrs]?|vorige[nmrs]?)(?!\p{L})/giu;

type Want =
  | { do: 'add'; text: string }
  | { do: 'dictate' }
  | { do: 'show' }
  | { do: 'wipe' }
  | { do: 'drop' }
  | { do: 'read'; q: string; last: boolean }
  | { do: 'sum'; q: string };

function understand(said: string): Want | null {
  const q = bare(said);
  if (SHOW.test(q)) return { do: 'show' };
  if (START.test(q)) return { do: 'dictate' };
  const plain = () => !(parseDay(q)?.rest ?? q).replace(FILLER, ' ').replace(/[\s,.:]+/g, '');
  const last = /(?<!\p{L})letzten? (?:tagebuch ?)?eintrag/iu.test(q) || /letzten? eintrag .*tagebuch/iu.test(q);
  if (DROP.test(q) && /tagebuch/iu.test(q)) return { do: last ? 'drop' : 'wipe' };
  if (SUM.test(q) && plain()) return { do: 'sum', q };
  if (READ.test(q) && plain()) return { do: 'read', q, last };
  const all = said.trim().replace(/\s+/g, ' ').replace(LEAD, '');
  for (const [i, head] of HEADS.entries()) {
    const m = all.match(head);
    if (!m) continue;
    const text = all.slice(m[0].length).replace(/^[\s,:.!–-]+/, '');
    if (text.replace(/[\s.!?]+/g, '') && !/^(?:ein|rein)[\s.!]*$/iu.test(text)) return { do: 'add', text: entryText(text) };
    if (i === HEADS.length - 1) return { do: 'dictate' };
  }
  return null;
}

// ------------------------------------------------------------------- reading

/** parseDay looks ahead, as for appointments. A diary looks back. */
export function pastDay(q: string, now = new Date()): { from: Date; to: Date; name: string } | null {
  const d = parseDay(q, now);
  if (!d) return null;
  let { from, to, name } = d;
  const today = day0(now);
  const last = /(?<!\p{L})(?:letzte[nms]?|vorige[nms]?)(?!\p{L})/iu.test(q);
  if (/Woche$/.test(name)) return { from, to, name };
  if (/Wochenende/.test(name)) {
    if (from > today || (last && to > today)) [from, to, name] = [day0(from, -7), day0(to, -7), 'letztes Wochenende'];
    return { from, to, name };
  }
  if (/Monat$/.test(name)) return { from, to, name };
  let back: Date | null = null;
  if (/montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag|sonnabend/iu.test(q)) {
    if (from > today || (last && from >= today)) back = day0(from, -7);
  } else if (from > today) {
    if (new RegExp(String.raw`\d\.\s?\d|${MONTHS.join('|')}`, 'iu').test(q)) back = new Date(from.getFullYear() - 1, from.getMonth(), from.getDate());
    else if (/(?<!\p{L})am /iu.test(q)) back = new Date(from.getFullYear(), from.getMonth() - 1, from.getDate());
  }
  if (back) [from, to] = [back, day0(back, 1)];
  return { from, to, name: /Tagen$/.test(name) ? name : dayName(from.getTime(), now) };
}

const line = (e: Entry) => `${upper(dayName(e.at))} um ${sayClock(new Date(e.at))}: ${sentence(e.text.replace(/\n+/g, ' '))}`;
/** Oldest first, and not endlessly. */
function sayEntries(list: Entry[]): string {
  const out: string[] = [];
  let long = 0;
  for (const e of [...list].sort((a, b) => a.at - b.at)) {
    let said = line(e);
    if (out.length && (out.length >= MOST || long + said.length > LONG)) break;
    if (said.length > LONG) said = `${said.slice(0, LONG)} …`;
    out.push(said);
    long += said.length;
  }
  return out.join(' ') + (out.length < list.length || long > LONG ? ' Den Rest findest du auf der Tagebuch-Seite.' : '');
}

async function read(want: { q: string; last: boolean }): Promise<Answer> {
  const all = await loadEntries();
  if (!all.length) return own('Dein Tagebuch ist noch leer.');
  const day = pastDay(want.q);
  if (day) {
    const list = all.filter((e) => e.at >= day.from.getTime() && e.at < day.to.getTime());
    return own(list.length ? sayEntries(list) : `${upper(day.name)} steht nichts in deinem Tagebuch.`);
  }
  return own(sayEntries(all.slice(0, want.last ? 1 : 3)));
}

async function summary(q: string, ctx: Ctx): Promise<Answer> {
  if (!(await ctx.gemma())) return own(`Zusammenfassen kann nur Gemma auf dem ${DEVICE}, und die ist noch nicht geladen. Speichern und Vorlesen geht auch ohne sie.`);
  const day = pastDay(q) ?? { from: day0(new Date(), -6), to: day0(new Date(), 1) };
  const list = (await loadEntries()).filter((e) => e.at >= day.from.getTime() && e.at < day.to.getTime());
  if (!list.length) return own('In dieser Zeit steht nichts in deinem Tagebuch.');
  // Gemma reads slowly and not much: the newest first, as long as there is room.
  const lines: string[] = [];
  let long = 0;
  for (const e of list) {
    const said = line(e).slice(0, 2000);
    if (lines.length && (long += said.length) > 6000) break;
    if (!lines.length) long = said.length;
    lines.unshift(said);
  }
  const got = await ctx.ai(`Fasse diese Tagebucheinträge in drei bis fünf kurzen deutschen Sätzen zusammen. Sprich mich mit du an. Erfinde nichts. Kein Markdown, keine Listen, keine Emojis.\n\n${lines.join('\n')}`, { own: true });
  if (!got.trim()) return own('Gemma hat gerade nicht geantwortet. Versuch es gleich noch einmal.');
  return own(`${got.trim()}${lines.length < list.length ? ' Ich habe nur die neuesten Einträge berücksichtigt.' : ''}`);
}

// ------------------------------------------------------------------- dictating and deleting

const DONE = /^(?:nein|nee|nö|nein danke|fertig|ich bin fertig|bin fertig|das war'?s|das wars|das war alles|mehr nicht|nichts(?: mehr)?|ende|schluss|beenden)(?: (?:danke|für heute))?$/iu;

/** Every sentence goes into the same entry, saved at once. */
function dictate(question: string, entry: Entry | null): Answer {
  const stopped = entry ? 'Gut, es steht in deinem Tagebuch.' : 'Okay, ich schreibe nichts auf.';
  return { ...own(question, async (said) => {
    const q = bare(said);
    if (DONE.test(q) || isNo(said)) return own(stopped);
    if (/^(?:ja|doch|ja noch (?:was|etwas))$/iu.test(q)) return dictate('Was noch?', entry);
    const words = entryText(said.replace(/^\s*ja[,.]\s+/iu, ''));
    if (words.length < 2) return dictate('Was noch?', entry);
    const next = entry ? { ...entry, text: `${entry.text} ${words}` } : newEntry(words);
    return (await save(next)) ? dictate('Notiert. Noch etwas?', next) : own(NOT_SAVED);
  }), stopped };
}

async function drop(): Promise<Answer> {
  const [e] = await loadEntries();
  if (!e) return own('Dein Tagebuch ist leer.');
  const start = e.text.length > 60 ? `${e.text.slice(0, 60)} …` : e.text;
  return own(`Soll ich den Eintrag von ${dayName(e.at).replace(/^am /, '')} um ${sayClock(new Date(e.at))} wirklich löschen? Er beginnt mit: ${start}`, async (yes) => {
    if (isNo(yes)) return own('Okay, er bleibt.');
    if (!isYes(yes)) return null;
    return own(await deleteEntry(e.id).then(() => 'Gelöscht.', () => 'Das Löschen hat nicht geklappt.'));
  });
}

export const diary: Extra = {
  hears: (said) => !!understand(said),
  async answer(said, ctx) {
    const want = understand(said);
    if (!want) return null;
    if (want.do === 'add') return own((await save(newEntry(want.text))) ? 'Notiert.' : NOT_SAVED);
    if (want.do === 'dictate') return dictate('Was möchtest du aufschreiben?', null);
    if (want.do === 'show') return ctx.show('diary'), own('Hier ist dein Tagebuch.');
    if (want.do === 'wipe') return ctx.show('diary'), own('Hier ist dein Tagebuch. Bestimmte oder alle Einträge löschst du auf dieser Seite.');
    try {
      return want.do === 'drop' ? await drop() : want.do === 'read' ? await read(want) : await summary(want.q, ctx);
    } catch {
      return own(NOT_READ);
    }
  },
};
