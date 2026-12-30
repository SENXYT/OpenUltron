/**
 * The evening check: a few short questions, one after the other. What you say is saved in the diary after every answer, so
 * nothing is lost when you stop. No AI is involved.
 */
import { items } from './agenda';
import { sayBag } from './bag';
import { noCalendar, sayDay } from './calendar';
import { entryText, newEntry, NOT_SAVED } from './diary';
import { putEntry, type Entry } from './diaryStore';
import { addTasks, openTasks, sayTasks, tasks } from './tasks';
import { bare, type Answer, type Ctx, type Extra } from './types';
import { day0 } from './when';

const START = /^(?:(?:(?:starte?|mach|mache|beginne|lass uns)(?: (?:mir|bitte|mal|den|einen))* )?(?:abend[ -]?check|tagesrückblick)(?: (?:starten|machen|beginnen))?|(?:lass uns )?(?:den )?tag (?:abschließen|abschliessen))$/iu;
const SKIP = /^(?:weiter|nächste frage|überspring\p{L}*(?: (?:das|die frage))?|keine ahnung|weiß (?:ich )?nicht|nein|nee|nö|keine[sr]?|noch nicht|egal|(?:gar )?nichts|nichts besonderes|nein danke)$/iu;
// The frame knows "stopp" and "abbrechen" itself; these end it too.
const END = /^(?:stopp?|abbrechen|beenden|ende|schluss|aufhören|hör (?:damit )?auf|das reicht|fertig für heute)$/iu;
const QUESTION = /^(?:wie|was|wann|wo|wer|warum|wieso|kannst|hast|ist)(?!\p{L}).*\?$|^(?:wie (?:spät|viele?|wird|ist|geht|heißt|alt|hoch|groß|weit)|wann (?:ist|kommt|habe|hab|muss)|wo (?:ist|liegt|sind)|wer (?:ist|war|hat)|warum (?:ist|sind|hat)|was (?:ist|bedeutet|heißt|kostet)|kannst du|hast du)(?!\p{L})/iu; // speech comes without the question mark

const MOODS: [RegExp, number][] = [
  [/nicht (?:so |mal |ganz )*(?:schlecht|übel|schlimm)/iu, 4],
  [/nicht (?:so |mal |besonders |wirklich |sehr )*(?:gut|toll|schön|super)/iu, 2],
  [/sehr schlecht|furchtbar|schrecklich|katastroph|ganz (?:schlimm|mies)/iu, 1],
  [/nicht (?:so )?(?:gut|toll|schön)|schlecht|mies|anstrengend|blöd|doof/iu, 2],
  [/geht so|so lala|okay|(?<!\p{L})ok(?!\p{L})|mittel|normal|durchwachsen|passt schon/iu, 3],
  [/sehr gut|super|toll|spitze|klasse|prima|wunderbar|fantastisch|großartig/iu, 5],
  [/gut|schön|nett|angenehm/iu, 4],
];
const NUMBERS = ['eins', 'zwei', 'drei', 'vier', 'fünf'];
export function moodOf(said: string): number | undefined {
  const n = said.match(/(?<![\d.,])[1-5](?![\d.,])/u)?.[0];
  if (n) return Number(n);
  const word = NUMBERS.findIndex((w) => new RegExp(String.raw`(?<!\p{L})${w}(?!\p{L})`, 'iu').test(said));
  if (word >= 0) return word + 1;
  return MOODS.find(([p]) => p.test(said))?.[1];
}

type Check = { entry: Entry; lines: string[]; kept: boolean; failed: boolean };
type Step = (said: string, ctx: Ctx) => Promise<Answer | null>;
const own = (said: string, next?: Step): Answer => ({ said, own: true, ...(next && { next }) });

/** Everything so far, into the same entry. What to add to the next sentence when that fails (said once). */
async function keep(c: Check, label: string, text: string, mood?: number): Promise<string> {
  c.lines.push(`${label}: ${text}`);
  c.entry = { ...c.entry, text: ['Abend-Check', ...c.lines].join('\n'), ...(mood && { mood }) };
  const told = c.failed;
  c.kept = await putEntry(c.entry).then(() => true, () => false);
  c.failed ||= !c.kept;
  return c.kept || told ? '' : `${NOT_SAVED} `;
}

/** Asks, and understands skip, stop and a question of your own. */
function ask(c: Check, question: string, take: (q: string, said: string, ctx: Ctx) => Promise<Answer | null>, skip: (ctx: Ctx) => Promise<Answer>): Answer {
  const stopped = c.kept ? 'Okay, Schluss. Was du gesagt hast, steht in deinem Tagebuch.' : 'Okay, Schluss.';
  return { ...own(question, async (said, ctx) => {
    const q = bare(said);
    if (END.test(q)) return own(stopped);
    if (SKIP.test(q)) return skip(ctx);
    if (QUESTION.test(said.trim())) return null; // something else: the check is over, what was said is saved
    return take(q, said, ctx);
  }), stopped };
}
const before = (note: string, a: Answer): Answer => ({ ...a, said: note + a.said });

const first = (c: Check): Answer =>
  ask(c, 'Gern. Deine Antworten kommen ins Tagebuch. Mit „weiter“ überspringst du, mit „stopp“ hörst du auf. Wie war dein Tag, von 1 bis 5?', async (_, said) => {
    const mood = moodOf(said);
    return before(await keep(c, 'Wie war dein Tag', mood ? `${mood} von 5 (${bare(said)})` : entryText(said), mood), good(c));
  }, async () => good(c));

const good = (c: Check): Answer =>
  ask(c, 'Was war heute schön?', async (_, said) => before(await keep(c, 'Schön', entryText(said)), bad(c)), async () => bad(c));

const bad = (c: Check): Answer =>
  ask(c, 'Was hat genervt oder ist liegen geblieben? Wenn nichts war, sag „weiter“.', async (_, said, ctx) => {
    const note = await keep(c, 'Genervt oder liegen geblieben', entryText(said));
    return before(note, done(c, ctx));
  }, async (ctx) => done(c, ctx));

function done(c: Check, ctx: Ctx): Answer {
  const list = sayTasks();
  if (!list) return tomorrow(c);
  const step = (question: string): Answer =>
    ask(c, question, async (q, said) => {
      if (/^(?:ja|doch|ja klar|ein paar|einiges)$/iu.test(q)) return step('Was denn?');
      return tick(c, q, said, ctx);
    }, async () => tomorrow(c));
  return step(`${list} Hast du davon etwas geschafft?`);
}

/** Your answer, as "hak … ab" for tasks.ts. */
async function tick(c: Check, q: string, said: string, ctx: Ctx): Promise<Answer> {
  const what = q.replace(/^(?:(?:ja|also|doch)[\s,]+)*(?:ich (?:habe|hab) )?/iu, '').replace(/[\s,]+(?:(?:ist|sind|habe ich|hab ich) )?(?:geschafft|erledigt|gemacht|gekauft|fertig)$/iu, '');
  const note = await keep(c, 'Geschafft', entryText(said));
  const run = async (one: string) => (tasks.hears(`hak ${one} ab`) ? tasks.answer(`hak ${one} ab`, ctx) : null);
  const names = /^(?:alles|alle|beides)$/iu.test(what) ? openTasks().map((t) => t.text) : [what];
  // "Milch und Brot": first as one task, then as two.
  const parts = names.length === 1 && !tasks.hears(`hak ${what} ab`) ? what.split(/\s*,\s*| und /u) : names;
  const answers: string[] = [];
  for (const part of parts) {
    const a = await run(part);
    if (a?.next) {
      const which = a.next;
      return own(note + a.said, async (s, x) => {
        const got = await which(s, x);
        return before(got ? `${got.said} ` : '', tomorrow(c));
      });
    }
    if (a) answers.push(a.said);
  }
  return before(note + `${answers.join(' ') || 'Das finde ich nicht auf deiner Liste.'} `, tomorrow(c));
}

const tomorrow = (c: Check): Answer =>
  ask(c, 'Woran soll ich dich morgen denken lassen?', async (q) => {
    const what = q.replace(/^(?:(?:erinner\p{L}* mich|denk\p{L}*)[\s,]+)?(?:(?:daran|dran)[\s,]+(?:dass ich )?|an (?:(?:den|die|das) )?)?/iu, '') || q;
    const added = addTasks([what]);
    const note = await keep(c, 'Morgen denken an', entryText(what));
    return end(c, note + (added < 0 ? 'Das konnte ich nicht auf die Liste setzen, der Speicher ist voll. ' : 'Das steht auf deiner Liste. '));
  }, async () => end(c, ''));

async function end(c: Check, note: string): Promise<Answer> {
  const now = new Date();
  const [from, to] = [day0(now, 1), day0(now, 2)];
  const list = await items(from, to, { tasks: false });
  const pack = sayBag(from, now);
  const next = list.length || !(await noCalendar()) ? `${sayDay(list, from, to, 'morgen')} ` : '';
  const saved = c.kept ? 'Der Abend-Check steht in deinem Tagebuch. ' : c.lines.length ? 'Ins Tagebuch konnte ich ihn nicht speichern. ' : '';
  return own(`${note}${next}${pack && `${pack} `}${saved}Schlaf gut.`);
}

export const evening: Extra = {
  hears: (said) => START.test(bare(said)),
  async answer(said) {
    if (!START.test(bare(said))) return null;
    const entry: Entry = { ...newEntry(''), kind: 'evening' };
    return first({ entry, lines: [], kept: false, failed: false });
  },
};
