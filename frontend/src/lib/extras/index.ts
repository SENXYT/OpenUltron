import { isNo } from '../notices';
import { calendar } from './calendar';
import { circle } from './circle';
import { diary } from './diary';
import { evening } from './evening';
import { morning } from './morning';
import { read } from './read';
import { remind } from './remind';
import { tasks } from './tasks';
import { bare, type Answer, type Ctx, type Extra, type Hooks } from './types';
import { dock } from './dock';

/** The first one that answers wins. */
const EXTRAS: Extra[] = [remind, evening, morning, diary, calendar, circle, read, tasks, dock];

const PATIENCE = 3 * 60_000; // an answer that comes later belongs to something else
let waiting: { next: NonNullable<Answer['next']>; stopped?: string; own?: boolean; until: number } | null = null;
const STOP = /^(?:stopp?|abbrechen|abbruch|brich ab|vergiss es|lass (?:es|gut sein)|doch nicht)$/iu;
const NOTHING = /^(?:egal|nichts)$/iu;

export const extraWaits = (now = Date.now()): boolean => !!waiting && waiting.until > now;
export const dropExtra = (): void => void (waiting = null);
/** Would an extra take this? For the locked tablet: they are all about what is yours. */
export const extraHears = (said: string): boolean => extraWaits() || EXTRAS.some((e) => e.hears(said));

/** An answer that asks back, made without a sentence of yours. */
export const holdExtra = (a: Answer): Answer => keep(a)!;

export function listenExtras(h: Hooks, all = EXTRAS): () => void {
  const stops = all.map((e) => e.listen?.(h));
  return () => stops.forEach((stop) => stop?.());
}

const keep = (a: Answer | null) => {
  if (a?.next) waiting = { next: a.next, stopped: a.stopped, own: a.own, until: Date.now() + PATIENCE };
  return a;
};

/** What Ultron says, or null when the sentence is for somebody else. */
export async function extraCommand(said: string, ctx: Ctx, all = EXTRAS): Promise<Answer | null> {
  const open = extraWaits() ? waiting : null;
  waiting = null;
  if (open) {
    if (STOP.test(bare(said)) || (!open.stopped && NOTHING.test(bare(said)))) return { said: open.stopped ?? 'Okay, ich lasse es.', own: open.own };
    const got = await open.next(said, ctx);
    if (got) return keep(got);
    if (isNo(said)) return { said: 'Okay.' };
  }
  for (const e of all) {
    if (!e.hears(said)) continue;
    const got = await e.answer(said, ctx);
    if (got) return keep(got);
  }
  return null;
}
