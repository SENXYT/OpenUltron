/** "Ich habe in Mathe S. 42 Nr. 3 auf, bis morgen", "Löse meine Mathe-Hausaufgabe", "Fotografier die Tafel": components/extras/HomeworkPage.tsx, BoardPage.tsx. */
import { addHomework, openHomework, setWork, watchHomework, workOf } from '../school/homework';
import { askNeeds, quickNeeds } from '../school/solve';
import { canon, isSubject, nextDay, subjectNow } from '../school/subjects';
import { readTasks, saveTasks, sayDue, stamp } from './tasks';
import { bare, type Answer, type Ctx, type Extra } from './types';
import { readWhen } from './when';

const own = (said: string, next?: Answer['next']): Answer => ({ said, own: true, ...(next && { next }) });

// ------------------------------------------------------------ understanding
/** Takes "bis Freitag", "zu morgen" out of the words, wherever it stands. "bis Seite 42" is no day and stays. */
export function cutDue(said: string, now = new Date()): { rest: string; due?: string; next?: boolean } {
  const words = said.split(' ');
  for (let i = 0; i < words.length; i++) {
    if (!/^[,(]?(?:bis|zu|zum|zur|für|fällig|abgabe)$/iu.test(words[i])) continue;
    for (let n = Math.min(words.length, i + 8); n > i + 1; n--) {
      const day = words.slice(i + 1, n).join(' ').replace(/^(?:(?:spätestens|bis|ist|zum|zur|zu|am|nächsten?(?= (?:stunde|mal))) )+/iu, '').replace(/[,;)]+$/, '');
      const rest = [...words.slice(0, i), ...words.slice(n)].join(' ').replace(/[\s,;]+$/, '');
      if (/^(?:nächste[ns]? )?(?:stunde|mal)$/iu.test(day)) return { rest, next: true };
      const w = readWhen(day, now);
      if (w?.dated && !w.end && !w.rest.trim()) return { rest, due: stamp(w.start, w.timed) };
    }
  }
  return { rest: said };
}
/** The subject at the beginning, up to three words long: "Mathe LK S. 42". */
function cutSubject(said: string): { subject: string; rest: string } | null {
  const words = said.split(' ');
  for (let n = Math.min(3, words.length); n; n--) {
    const name = words.slice(0, n).join(' ').replace(/[:,]+$/, '');
    if (isSubject(name)) return { subject: canon(name), rest: words.slice(n).join(' ').replace(/^[\s:,–-]+/, '') };
  }
  return null;
}

type Want =
  | { do: 'add'; text: string; subject?: string; due?: string; next?: boolean }
  | { do: 'solve' | 'show'; subject: string }
  | { do: 'board' };

const HAVE = String.raw`(?:ich|wir) (?:habe|hab|haben|ham)(?: (?:heute|noch|jetzt|gerade))*`;
const HW = String.raw`hausaufgaben?`;
const FOR = new RegExp(String.raw`^${HAVE}((?: (?:bis|zu|zum|für) .+?)? in .+?) (?:auf|aufbekommen|aufgekriegt|zu (?:machen|erledigen) auf|als ${HW} auf)(?:[\s,:]+((?:bis|zu|zum|zur|für|und zwar) .+))?$`, 'iu');
const TURNED = new RegExp(String.raw`^in (.+?) (?:habe|hab|haben) (?:ich|wir) (.+?) auf(?:bekommen|gekriegt)?(?:[\s,:]+((?:bis|zu|zum|zur|für) .+))?$`, 'iu');
const THIS = new RegExp(String.raw`^${HAVE} (?:(?:diese|folgende|eine|noch eine|neue|eine neue) )?(?:([\p{L}]+)[- ]?)?${HW}([^:]*?)\s*:\s*(.+)$`, 'iu');
const NEW = new RegExp(String.raw`^(?:(?:(?:neue|notiere?|schreibe?|trag|trage|füge?|erstelle?|merke?(?: dir)?|speichere?)(?: (?:mir|bitte|die|eine|neue|diese|als|meine|noch))* )?)(?:([\p{L}]+)-)?${HW}(?: (?:auf|ein|hinzu|dazu|an))?(?:(\s*[:,]\s*)|\s+)(?:(?:in|für) )?(.+)$`, 'iu');
const AS = new RegExp(String.raw`^(?:schreibe?|notiere?|trag|trage|setze?|nimm|speichere?) (?:mir )?(.+?) als (?:neue )?${HW}(?: (?:auf|ein))?(?: (?:in|für) (.+?))?(?: (?:auf|ein))?$`, 'iu');
const SOLVE = new RegExp(String.raw`^(?:kannst du |könntest du )?(?:(?:mach|mache|löse?|erledige?|bearbeite?|rechne|beantworte?) |hilf mir (?:bei|mit) )?(?:(?:bitte|mir|mal|jetzt) )*(?:(?:meine[rn]?|die|der|den) )?(?:([\p{L} ]+?)[- ]?)?${HW}(?: (?:in|für|von|aus) ([\p{L} ]+?))?( machen| lösen| erledigen)?$`, 'iu');
const VERB = /^(?:kannst du |könntest du )?(?:(?:mach|mache|löse?|erledige?|bearbeite?|rechne|beantworte?) |hilf mir )| (?:machen|lösen|erledigen)$/iu;
const SHOW = new RegExp(String.raw`^(?:zeige?|öffne) (?:mir )?(?:(?:alle|meine|die) )*(?:([\p{L} ]+?)[- ]?)?${HW}(?: (?:in|für|von) ([\p{L} ]+?))?(?: (?:an|öffnen|zeigen))?$|^(?:meine )?hausaufgaben(?: (?:öffnen|zeigen|anzeigen))?$`, 'iu');
const BOARD = new RegExp(
  String.raw`^(?:(?:mach|mache|nimm|neues?|ein|starte?)(?: (?:mir|ein|das|neues))* )?(?:tafel(?:foto|bild)s?|foto (?:von der|der) tafel)(?: (?:machen|aufnehmen|auf|abfotografieren|fotografieren))?$|^(?:fotografiere?|knipse?|scanne?|lies|lese|schreibe?) (?:(?:mir|mal|bitte) )*(?:die tafel|das tafelbild|das whiteboard|das smartboard)(?: ab)?$|^(?:mach|nimm) (?:mir |mal )*(?:ein )?(?:foto|bild) (?:von der|der|vom) (?:tafel|tafelbild|whiteboard|smartboard)$`, 'iu');
/** A question, or nothing to write down. */
const NONE = /^(?:(?:gar|noch|heute|leider) )*(?:nichts|nix|was|etwas|viel|wenig|einiges|kein(?:e[nr]?)?(?: \p{L}+)?|irgendwas|genug)$/iu;
const EMPTY = new RegExp(String.raw`^(?:(?:eine|die|viele|ein paar|noch|neue) )*${HW}$`, 'iu');

const known = (name: string | undefined): string | null => (!name?.trim() ? '' : isSubject(name.trim()) ? canon(name.trim()) : null);

export function parseHomework(said: string, now = new Date()): Want | null {
  const s = bare(said).replace(/^(trage?|schreibe?|füge?) (.+) (?:ein|auf|hinzu|dazu)$/iu, '$1 $2')
    .replace(/^((?:trage?|schreibe?|notiere?|füge?) (?:.+ )?)(\p{L}+) (?=hausaufgabe)/iu, (all, a: string, name: string) => (isSubject(name) ? `${a}${name}-` : all));
  if (/^(?:was|welche|wann|wie|warum|wo|wer|habe?|hab|haben|gibt|muss|ist|sind)(?!\p{L})/iu.test(s)) return null; // questions are for others
  if (BOARD.test(s)) return { do: 'board' };
  const add = (words: string, subject = ''): Want | null => {
    const cut = cutDue(words, now);
    const own = subject ? null : cutSubject(cut.rest);
    const text = (own?.rest ?? cut.rest).replace(/^(?:und zwar|dass)\s+/iu, '').replace(/^[\s:,–-]+|[\s,]+$/g, '');
    if (NONE.test(text)) return null;
    return { do: 'add', text: EMPTY.test(text) ? '' : text, ...((subject || own) && { subject: subject || own!.subject }), ...(cut.due && { due: cut.due }), ...(cut.next && { next: true }) };
  };

  let m = s.match(FOR);
  if (m) {
    // "in der Küche das Licht auf" has no subject in it
    const at = m[1].toLowerCase().indexOf(' in ');
    const cut = cutSubject(m[1].slice(at + 4));
    if (!cut || !cut.rest) return null;
    return add(`${cut.rest} ${m[1].slice(0, at).trim()} ${m[2] ?? ''}`.trim().replace(/\s+/g, ' '), cut.subject);
  }
  m = s.match(TURNED);
  if (m) return isSubject(m[1]) ? add(`${m[2]} ${m[3] ?? ''}`.trim(), canon(m[1])) : null;
  m = s.match(THIS);
  if (m) {
    const middle = (m[2] ?? '').replace(/(?<!\p{L})(?:auf(?:bekommen|gekriegt)?|bekommen|gekriegt)(?!\p{L})/giu, '').replace(/^\s*(?:in|für)\s+/iu, '').trim();
    const cut = cutSubject(middle);
    if (middle && !cut && !cutDue(middle, now).due && !cutDue(middle, now).next) return null;
    return add(`${m[3]} ${cut ? cut.rest : middle}`.trim(), cut?.subject ?? known(m[1]) ?? '');
  }
  // before NEW: "Hausaufgabe Mathe zeigen" is no new one
  m = s.match(SHOW);
  if (m) {
    const subject = known(m[1] ?? m[2]);
    return subject === null ? null : { do: 'show', subject };
  }
  m = s.match(SOLVE);
  if (m && VERB.test(s)) {
    const subject = known(m[1] ?? m[2]);
    return subject === null ? null : { do: 'solve', subject };
  }
  m = s.match(AS);
  if (m) return add(m[1], (m[2] && known(cutDue(m[2], now).rest)) || '');
  m = s.match(NEW);
  if (m) {
    const subject = known(m[1]);
    if (subject === null) return null;
    // "Hausaufgaben sind doof": without a pause it needs a subject and more than that
    const cut = subject ? null : cutSubject(m[3]);
    if (!m[2] && !subject && (!cut || !cut.rest)) return null;
    return add(m[3], subject);
  }
  return null;
}

// -------------------------------------------------------------------- doing
const FULL = 'Das konnte ich nicht speichern, der Speicher ist voll.';
const soon = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<undefined>((r) => setTimeout(r, ms))]);
const show = (text: string) => (text.length > 90 ? `${text.slice(0, 90).replace(/\s+\S*$/, '')} …` : text);

async function put(w: Extract<Want, { do: 'add' }>, ctx: Ctx, now = new Date()): Promise<Answer> {
  if (!w.text) return own(`Was hast du${w.subject ? ` in ${w.subject}` : ''} auf?`, async (said, c) => put({ ...w, ...cutText(said), subject: w.subject }, c));
  let subject = w.subject ?? '';
  const guessed = !subject;
  subject ||= subjectNow(now);
  if (!subject)
    return own('Für welches Fach ist das?', async (said, c) => {
      const name = bare(said).replace(/^(?:(?:das ist|ist|für|in|das fach) )+/iu, '');
      return name.split(' ').length > 3 ? null : put({ ...w, subject: name }, c);
    });
  const due = w.due ?? (nextDay(subject, now) || undefined);
  const got = addHomework({ subject, text: w.text, due }, now.getTime());
  if (!got) return own(FULL);
  const { task, fresh } = got;
  let needs = workOf(task.id).needs ?? quickNeeds(task.text);
  if (needs !== undefined) setWork(task.id, { needs });
  else if (fresh) {
    // A short question to an AI. You don't wait long for it: the page shows it later.
    const asked = askNeeds(ctx.ai, { text: task.text, subject: task.subject! }, ctx.signal).then((n) => (n !== undefined && setWork(task.id, { needs: n }), n));
    needs = await soon(asked, 5000);
  }
  const when = !task.due ? '' : `, ${sayDue(task.due)}${w.due || w.next || !fresh ? '' : ', das ist die nächste Stunde'}`;
  const first = `${fresh ? 'Notiert' : 'Das steht schon da'}: ${task.subject}${guessed ? ' (das Fach von eben)' : ''}, ${show(task.text)}${when}.`;
  const pages = needs ? ` Zum Lösen brauche ich: ${needs}. Sag „Löse meine ${task.subject}-Hausaufgabe“, wenn du fotografieren willst.` : '';
  if (task.due) return own(first + pages);
  return {
    ...own(`${first}${pages} Bis wann ist das?`, async (said) => {
      const day = bare(said);
      if (/^(?:egal|weiß (?:ich )?nicht|keine ahnung|ohne(?: datum)?|nein|nichts|irgendwann)$/iu.test(day)) return own('Okay, ohne Datum.');
      const cut = cutDue(/^(?:bis|zu|zum|für)(?!\p{L})/iu.test(day) ? day : `bis ${day}`, new Date());
      if (!cut.due || cut.rest) return null;
      return saveTasks(readTasks().map((t) => (t.id === task.id ? { ...t, due: cut.due } : t))) ? own(`Gut, ${sayDue(cut.due)}.`) : own(FULL);
    }),
    soft: true, // it is on the list already
  };
}
const cutText = (said: string) => {
  const cut = cutDue(bare(said));
  return { text: cut.rest.replace(/ auf$/iu, ''), ...(cut.due && { due: cut.due }) };
};

/** The page waits for how the solution shall be: the next sentence is meant for it. */
let wish: { take: (said: string) => void; until: number } | null = null;
export const hearWish = (take: ((said: string) => void) | null): void => void (wish = take && { take, until: Date.now() + 60_000 });
const waits = () => !!wish && Date.now() < wish.until;

export const homework: Extra = {
  hears: (said) => waits() || !!parseHomework(said),
  async answer(said, ctx) {
    if (waits()) {
      const { take } = wish!;
      wish = null;
      take(said.trim());
      return own('Okay, ich ändere die Lösung.');
    }
    const w = parseHomework(said);
    if (!w) return null;
    if (w.do === 'add') return put(w, ctx);
    if (w.do === 'board') return ctx.show('board'), { said: 'Mach ein Foto von der Tafel. Ich schreibe es sauber auf.' };
    const open = openHomework(w.subject);
    const where = w.subject ? ` in ${w.subject}` : '';
    if (w.do === 'show') {
      ctx.show('homework');
      return own(open.length ? `Du hast ${open.length === 1 ? 'eine offene Hausaufgabe' : `${open.length} offene Hausaufgaben`}${where}.` : `Du hast${where} keine offenen Hausaufgaben.`);
    }
    if (!open.length) return ctx.show('homework'), own(`Ich kenne keine offene Hausaufgabe${where}. Sag mir zum Beispiel: „Ich habe in Mathe S. 42 Nr. 3 auf“.`);
    const t = open[0];
    const others = open.length - 1;
    const which = `${t.subject}: ${show(t.text)}.${others ? ` Danach ${others === 1 ? 'kommt noch eine' : `kommen noch ${others}`}.` : ''}`;
    const work = workOf(t.id);
    if (work.solution) return ctx.show('homework', t.id), own(`${which} Die Lösung steht schon da.`);
    const needs = work.needs ?? quickNeeds(t.text);
    if (needs && !work.photos.length) return ctx.show('homework', t.id), own(`${which} Ich brauche dafür: ${needs}. Mach ein Foto davon oder wähle ein Bild.`);
    // Nothing is missing, or it isn't known yet: then the page asks.
    if (needs === undefined && !work.photos.length) return ctx.show('homework', t.id), own(`${which} Wenn du ein Buch dafür brauchst, fotografier die Seite. Dann tippe auf Lösen.`);
    return ctx.show('homework', `${t.id} solve`), own(`${which} Ich fange an.`);
  },
  listen: () => watchHomework(),
};
