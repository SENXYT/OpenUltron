/** Your list of things to do and to buy. Kept on the tablet only. */
import { isNo, isYes } from '../notices';
import { shelf } from './keep';
import { bare, type Answer, type Ctx, type Extra } from './types';
import { readWhen, sayWhen } from './when';

/** due: "2026-12-31" or "2026-12-31T18:00", on your clock. subject: homework for it. untis: came from there. */
export type Task = { id: string; text: string; at: number; done?: number; due?: string; subject?: string; untis?: string; edited?: number };
export const DUE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?:T(?:[01]\d|2[0-3]):[0-5]\d)?$/;
const MOST = 300;

export const taskShelf = shelf<Task>('ultron.phone.tasks', (t) => typeof t.text === 'string' && typeof t.at === 'number');
export const readTasks = (): Task[] => taskShelf.read();
/** false: the tablet had no room for it. */
export const saveTasks = (list: Task[], now?: number): boolean => taskShelf.save(list, now);
const same = (a: string, b: string) => a.toLocaleLowerCase('de') === b.toLocaleLowerCase('de');
const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s\-–•*.,:;]+|[\s,;:]+$/g, '').slice(0, 200);
/** Adds what isn't open already. How many were added, or -1 when it couldn't be kept. */
export type NewTask = { text: string; due?: string; subject?: string };
export function addTasks(texts: (string | NewTask)[], now = Date.now()): number {
  const list = readTasks();
  const fresh: Task[] = [];
  for (const x of texts) {
    const { text, due, subject } = typeof x === 'string' ? ({ text: x } as NewTask) : x;
    const t = tidy(text);
    const s = subject ? tidy(subject).slice(0, 40) : undefined;
    if (!t || [...list, ...fresh].some((o) => !o.done && same(o.text, t) && (!s || !o.subject || same(o.subject, s)))) continue;
    fresh.push({ id: crypto.randomUUID(), text: t[0].toLocaleUpperCase('de') + t.slice(1), at: now, ...(due && DUE.test(due) && { due }), ...(s && { subject: s }) });
  }
  if (!fresh.length) return 0;
  const kept = [...list, ...fresh];
  // no room: the oldest done ones go first, an open one never
  const drop = new Set(kept.filter((t) => t.done).sort((a, b) => a.done! - b.done!).slice(0, Math.max(0, kept.length - MOST)));
  return saveTasks(kept.filter((t) => !drop.has(t))) ? fresh.length : -1;
}
export const openTasks = (): Task[] => readTasks().filter((t) => !t.done);

const and = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} und ${l[l.length - 1]}`);
/** "Du hast noch 3 Aufgaben: …" For the morning brief too. '' when nothing is open. */
export function sayTasks(list = openTasks()): string {
  if (!list.length) return '';
  const some = list.slice(0, 6).map((t) => (t.text.length > 90 ? `${t.text.slice(0, 90).replace(/\s+\S*$/, '')} …` : t.text)); // homework can be long
  return `${list.length === 1 ? 'Auf deiner Liste steht noch' : `Auf deiner Liste stehen noch ${list.length} Sachen`}: ${and(some)}${list.length > 6 ? ' und mehr' : ''}.`;
}

/** "bis morgen", "bis Freitag, 8. Januar um 18 Uhr" */
export const sayDue = (due: string): string => `bis ${sayWhen(new Date(due.includes('T') ? due : `${due}T00:00`), !due.includes('T')).replace(/^am /, '')}`;

const LIST = String.raw`(?:(?:die|der|den|meine[rn]?|unsere[r]?|deine[r]?) )?(?:(?:aufgaben|einkaufs|erledigungs|to[- ]?do[- ]?|merk)[- ]?liste|liste|einkaufszettel|aufgaben|to[- ]?dos?)`;
const ADD = [
  new RegExp(String.raw`^(?:setz|setze|schreib|schreibe|pack|packe|tu|tue|nimm|füg|füge|notier|notiere) (?:mir )?(.+?) (?:auf|in|zu) (?:(?:den|meinen) einkaufszettel|${LIST})(?: (?:drauf|dazu|hinzu|auf|ein))?$`, 'iu'),
  new RegExp(String.raw`^(?:setz|setze|schreib|schreibe|pack|packe|tu|tue) (?:auf|in) (?:(?:den|meinen) einkaufszettel|${LIST})\s*[:,]?\s+(.+)$`, 'iu'),
  /^(?:neue aufgaben?|aufgabe|to[- ]?do|(?:erstelle?|mach|notiere?) (?:mir )?(?:eine )?(?:neue )?aufgabe)\s*[:,]\s*(.+)$/iu,
  /^(?:neue aufgabe|erstelle? (?:mir )?(?:eine )?(?:neue )?aufgabe) (.+)$/iu,
];
const SHOW = new RegExp(String.raw`^(?:zeige?|öffne) (?:mir )?${LIST}(?: an)?$`, 'iu');
const ASK = new RegExp(String.raw`^(?:was (?:steht|ist) (?:(?:noch|heute|alles) )*(?:auf|in) (?:(?:dem|meinem) einkaufszettel|${LIST})|lies (?:mir )?${LIST}(?: vor)?|(?:was sind|welche|was für) (?:meine )?(?:offenen )?aufgaben(?: (?:habe|hab) ich(?: noch)?(?: offen)?)?|habe ich noch aufgaben|was (?:muss|soll) ich (?:(?:heute|noch) )+(?:machen|tun|erledigen|einkaufen|kaufen))$`, 'iu');
const DONE = [/^(?:hake?|streiche?|streich) (.+?) (?:ab|weg|durch|(?:von|aus) (?:der|meiner) liste)$/iu, /^(?:ich (?:habe|hab) )?(.+?) (?:ist |sind )?(?:erledigt|abgehakt|fertig gemacht|gekauft)$/iu];
const WIPE = /^(?:lösche?|entferne?|räum|leere?) (?:(?:alle|die|meine|alles) )*(?:(erledigten? ?(?:aufgaben|sachen|punkte)?|erledigte[ns]?)|(?:ganze )?(?:aufgaben|einkaufs|to[- ]?do[- ]?)?-?liste|(?:ganzen )?(?:aufgaben|to[- ]?dos)|den einkaufszettel)(?: (?:auf|leer))?$/iu;

/** "Milch, Eier und Brot": three. "Mama und Papa anrufen", "Bett machen und lüften": one, when in doubt. */
const split = (what: string): string[] => {
  const parts = what.split(/\s*,\s*/).filter(Boolean);
  const last = parts[parts.length - 1] ?? '';
  const and = last.match(/^(\S+(?: \S+)?) und (\S+(?: \S+)?)$/u);
  return and && (parts.length > 1 || /(?:^| )\p{Lu}\S*$/u.test(and[2])) && [and[1], and[2]].every((w) => /^(?:\d+ )?\p{Lu}/u.test(w)) ? [...parts.slice(0, -1), and[1], and[2]] : parts;
};
const words = (s: string) => new Set(s.toLocaleLowerCase('de').match(/[\p{L}\p{N}]{3,}/gu) ?? []);
/** The open tasks that sentence is about. */
function about(what: string): Task[] {
  const open = openTasks();
  const exact = open.filter((t) => same(t.text, what));
  if (exact.length) return exact;
  const want = [...words(what.replace(/^(?:die|den|das|der) /i, ''))];
  return want.length ? open.filter((t) => want.every((w) => words(t.text).has(w))) : [];
}
const FULL = 'Das konnte ich nicht speichern, der Speicher ist voll.';
/** "Mathe S. 42 bis Freitag": due then. */
const dated = (what: string): (string | NewTask)[] => {
  const m = what.match(/^(.+?)[\s,]+(bis .+)$/iu);
  const w = m && readWhen(m[2].replace(/^bis (?:zum |spätestens )?/iu, ''));
  if (!m || !w?.dated || w.end || w.rest.replace(/^(?:bis|zum|spätestens)$/iu, '').trim()) return split(what);
  return split(m[1]).map((text) => ({ text, due: stamp(w.start, w.timed) }));
};
const two = (n: number) => String(n).padStart(2, '0');
/** As a due date is kept. */
export const stamp = (d: Date, timed: boolean) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}${timed ? `T${two(d.getHours())}:${two(d.getMinutes())}` : ''}`;

/** Puts them on the list and says so. */
export const added = (list: (string | NewTask)[]): Answer => {
  const n = addTasks(list);
  if (n < 0) return { said: FULL, own: true };
  const names = and(list.map((t) => (typeof t === 'string' ? tidy(t) : `${tidy(t.text)}${t.due ? ` (${sayDue(t.due)})` : ''}`)));
  return { said: n ? `${names} ${list.length > 1 ? 'stehen' : 'steht'} auf deiner Liste.` : `${names} ${list.length > 1 ? 'stehen' : 'steht'} schon auf deiner Liste.`, own: true };
};
const finish = (t: Task[]): Answer => {
  const ids = new Set(t.map((x) => x.id));
  if (!saveTasks(readTasks().map((x) => (ids.has(x.id) ? { ...x, done: Date.now() } : x)))) return { said: FULL, own: true };
  const left = openTasks().length;
  return { said: `Abgehakt: ${and(t.map((x) => x.text))}. ${left ? `Noch ${left} offen.` : 'Damit ist alles erledigt.'}`, own: true };
};

/** "Schreib hier: …", "Schreib in WhatsApp an Mama: … auf die Liste": text for another app (lib/write.ts). */
export const elsewhere = (what: string): boolean => /^(?:hier|da)(?!\p{L})|^(?:in|an|bei) \S|:\s/iu.test(what);

/** "Setz die drei Aufgaben auf die Liste": the ones you just talked about. */
const THOSE = /^(?:(?:die|diese|meine|alle|mir) )*(?:(?:\d+|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|paar|beiden|genannten|ganzen|neuen?) )*(?:aufgaben?|sachen|dinge|punkte|to[- ]?dos?|hausaufgaben)(?: (?:da|von (?:eben|vorhin|gerade)))?$|^(?:das|die|sie|es|alles|alle|beides?|diese[ns]?)(?: (?:alles|alle|da))?$/iu;
const ASK_THOSE = (talk: string) =>
  `Hier ist ein Gespräch zwischen einem Nutzer und seinem Assistenten. Welche Aufgaben hat der Nutzer zuletzt genannt? Schreib nur diese Aufgaben, jede in eine eigene Zeile, kurz, ohne Nummern und ohne weiteren Text. Erfinde nichts dazu. Gibt es keine, schreib nur: keine\n\n${talk}`;
const NOT_CLEAR = 'Ich weiß nicht sicher, welche Aufgaben du meinst. Sag sie mir bitte noch einmal, zum Beispiel: „Setz Mathe und Müll auf die Liste“.';
/** Looks them up in the conversation. */
async function those(ctx: Ctx): Promise<Answer> {
  const talk = ctx.talk?.() ?? '';
  const got = talk ? await ctx.ai(ASK_THOSE(talk)) : '';
  const list = got.split('\n').map((l) => tidy(l.replace(/^\s*(?:\d+[.)]|[-*•–])\s*/, '').replace(/\*\*/g, ''))).filter((l) => l && !/^keine\.?$/iu.test(l) && !THOSE.test(l));
  // A whole paragraph is no list.
  if (!list.length || list.length > 20 || list.some((l) => l.length > 160)) return { said: NOT_CLEAR, own: true };
  return added(list);
}

type Want = { do: 'add' | 'those' | 'done' | 'ask' | 'show' | 'wipe'; what: string };
function parse(said: string): Want | null {
  const s = bare(said);
  if (SHOW.test(s)) return { do: 'show', what: '' };
  if (ASK.test(s)) return { do: 'ask', what: '' };
  const wipe = s.match(WIPE);
  if (wipe) return { do: 'wipe', what: wipe[1] ? 'done' : 'all' };
  for (const p of ADD) {
    const m = s.match(p);
    // "Schreib in Notes …" belongs to lib/write.ts, "Schreib Mama …" to nobody here
    if (m && !(p === ADD[0] && elsewhere(m[1])) && !/(?<!\p{L})(?:notes|notizen)(?!\p{L})/iu.test(s)) {
      const what = m[1].replace(/^(?:(?:bitte|mal|noch|auch)\s+)+/i, '');
      return { do: THOSE.test(what) ? 'those' : 'add', what };
    }
  }
  for (const p of DONE) {
    const m = s.match(p);
    if (m && about(m[1]).length) return { do: 'done', what: m[1] };
  }
  return null;
}

export const tasks: Extra = {
  hears: (said) => !!parse(said),
  async answer(said, ctx) {
    const w = parse(said);
    if (!w) return null;
    if (w.do === 'add') return added(dated(w.what));
    if (w.do === 'those') return those(ctx);
    if (w.do === 'show') return ctx.show('tasks'), { said: sayTasks() || 'Deine Liste ist leer.', own: true };
    if (w.do === 'ask') return { said: sayTasks() || 'Auf deiner Liste steht nichts mehr.', own: true };
    if (w.do === 'wipe') {
      const gone = readTasks().filter((t) => w.what === 'all' || t.done);
      if (!gone.length) return { said: w.what === 'all' ? 'Deine Liste ist schon leer.' : 'Es gibt nichts Erledigtes zu löschen.', own: true };
      return {
        said: `Soll ich ${w.what === 'all' ? 'die ganze Liste' : 'alles Erledigte'} löschen? Das sind ${gone.length === 1 ? 'ein Eintrag' : `${gone.length} Einträge`}.`,
        own: true,
        next: async (yes) => {
          if (isNo(yes)) return { said: 'Okay, ich lasse alles stehen.' };
          if (!isYes(yes)) return null;
          const ids = new Set(gone.map((t) => t.id));
          return { said: saveTasks(readTasks().filter((t) => !ids.has(t.id))) ? 'Gelöscht.' : FULL };
        },
      };
    }
    const found = about(w.what);
    if (found.length === 1) return finish(found);
    return {
      said: `Welche meinst du: ${and(found.slice(0, 5).map((t) => t.text))}?`,
      own: true,
      next: async (which) => {
        if (/^(?:alle|beide)/iu.test(bare(which))) return finish(found);
        const one = found.filter((t) => about(bare(which)).some((x) => x.id === t.id));
        return one.length === 1 ? finish(one) : null;
      },
    };
  },
};
