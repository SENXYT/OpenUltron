import { parseCommand, runCommand } from '../commands';
import { worksLocked } from '../locked';
import { isNo, isYes } from '../notices';
import { alarms } from './alerts';
import { bag } from './bag';
import { calendar } from './calendar';
import { circle } from './circle';
import { diary } from './diary';
import { evening } from './evening';
import { focusTime } from './focus';
import { grades } from './grades';
import { homework } from './homework';
import { morning } from './morning';
import { read } from './read';
import { remind } from './remind';
import { schoolExtra } from './school';
import { study } from './study';
import { tasks } from './tasks';
import { bare, type Answer, type Ctx, type Extra, type Hooks } from './types';
import { dock } from './dock';
import { week } from './week';

/** The first one that answers wins. */
const EXTRAS: Extra[] = [remind, evening, morning, diary, study, bag, week, homework, grades, schoolExtra, calendar, circle, read, focusTime, tasks, dock, alarms];

const PATIENCE = 3 * 60_000; // an answer that comes later belongs to something else
const LATE = 10 * 60_000;
const WRITING = 60 * 60_000; // but the diary may take you long, and it must not end up with an online AI
let waiting: (Answer & { next: NonNullable<Answer['next']>; since: number }) | null = null;
const STOP = /^(?:stopp?|abbrechen|abbruch|brich ab|vergiss es|lass (?:es|gut sein)|doch nicht)$/iu;
const NOTHING = /^(?:egal|nichts)$/iu;

const fresh = (now = Date.now()): boolean => !!waiting && now - waiting.since < (waiting.stopped ? WRITING : PATIENCE);
export const extraWaits = (now = Date.now()): boolean => fresh(now) && !waiting!.soft;
/** What he says about it, if he has something to say. */
export function dropExtra(): string | undefined {
  const left = extraWaits() ? waiting?.stopped : undefined;
  waiting = null;
  return left;
}
/** "Nein danke", "nichts", "das war's" answer a question. "Schalte dich aus", "Tschüss" and "Gute Nacht" don't. */
export const answersExtra = (said: string): boolean => !/(?<!\p{L})(?:aus|ab|ausschalten|ausmachen|abschalten|beende|zuzuhören|brauch\p{L}*|tschüss|bis später|gute nacht|geh schlafen|gehen|still|ruhig)(?!\p{L})/iu.test(said);
/** Would an extra take this? For the locked tablet: they are all about what is yours. */
export const extraHears = (said: string): boolean => extraWaits() || EXTRAS.some((e) => e.hears(said));

/** An answer that asks back, made without a sentence of yours. */
export const holdExtra = (a: Answer): Answer => keep(a)!;

export function listenExtras(h: Hooks, all = EXTRAS): () => void {
  const stops = all.map((e) => e.listen?.(h));
  return () => stops.forEach((stop) => stop?.());
}

const keep = (a: Answer | null) => {
  if (a?.next) waiting = { ...a, next: a.next, since: Date.now() };
  return a;
};

/** What Ultron says, or null when the sentence is for somebody else. */
export async function extraCommand(said: string, ctx: Ctx, all = EXTRAS): Promise<Answer | null> {
  const open = fresh() ? waiting : null;
  waiting = null;
  if (open) {
    if (!open.soft && (STOP.test(bare(said)) || (!open.stopped && NOTHING.test(bare(said))))) return { said: open.stopped ?? 'Okay, ich lasse es.', own: open.own };
    const command = bare(said).split(' ').length > 2 ? parseCommand(said) : null;
    // "Stell einen Timer auf 10 Minuten" is no answer. In the diary he does it and asks on.
    if (command && !(open.stopped && worksLocked(command))) return hear(said, ctx, all);
    if (command) {
      const done = await runCommand(command);
      if (done) return keep({ ...open, said: `${done} ${open.said}` });
    }
    // You were away for long: is it still for the diary? It must not go online unasked.
    if (open.stopped && Date.now() - open.since > LATE) return keep({
      said: 'Gehört das noch zu deinem Tagebuch?', own: true, stopped: open.stopped,
      next: async (yes, c) => (isYes(yes) ? open.next(said, c) : { said: 'Okay, dann lasse ich es weg.', own: true }),
    });
    const got = await open.next(said, ctx);
    if (got) return keep(got);
    if (isNo(said)) return { said: 'Okay.' };
  }
  return hear(said, ctx, all);
}

async function hear(said: string, ctx: Ctx, all: Extra[]): Promise<Answer | null> {
  for (const e of all) {
    if (!e.hears(said)) continue;
    const got = await e.answer(said, ctx);
    if (got) return keep(got);
  }
  return null;
}
