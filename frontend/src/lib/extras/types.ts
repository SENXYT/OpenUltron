/**
 * The extras (phase 6): each is a module of its own in this folder, listed in index.ts. An extra hears a sentence, does its job on the
 * tablet and answers in one or two short German sentences. It can ask back: then it gets your next sentence as well.
 */
export type PageId = 'diary' | 'tasks' | 'read' | 'reminders' | 'dock' | 'calendar' | 'sync' | 'grades' | 'focus' | 'school' | 'homework' | 'board';

export type Ctx = {
  /** You said "privat", or this chat is private: only Gemma may see it, and nothing goes online. */
  own: boolean;
  signal: AbortSignal;
  /** Asks an AI for plain text; '' when none answered. own: only Gemma on the tablet. image: a data URL, or up to 5.
   * smart: the clever models, with time to think. failed: why there was nothing. Never throws. */
  ai(ask: string, o?: { own?: boolean; image?: string | string[]; smart?: boolean; signal?: AbortSignal; failed?: (why: string) => void }): Promise<string>;
  /** What you two said last, one line each; without what is private, unless only Gemma gets to see it. */
  talk?(): string;
  /** Is Gemma on the tablet and ready? */
  gemma(): Promise<boolean>;
  /** Opens one of the extras' pages, over the chat. */
  show(page: PageId, arg?: string): void;
};

export type Answer = {
  said: string;
  /** Yours alone (diary, calendar …): spoken with the tablet's own voice, and no online AI sees it later. */
  own?: boolean;
  /** Ultron asked something: your next sentence comes here. null: it was about something else after all. */
  next?: (said: string, ctx: Ctx) => Promise<Answer | null>;
  /** What he says when you stop here. With it „nichts“ and „egal“ are answers like any other. */
  stopped?: string;
  /** The job is done, next only waits for a correction: it doesn't count as a question. */
  soft?: boolean;
};

/** What the tablet starts by itself: a reminder is due, the charger is in, something was circled. */
export type Hooks = {
  /** Says it, unless the tablet is locked: then it only stands in the chat. */
  announce(text: string): void;
  show: Ctx['show'];
  /** As if you had said it. */
  ask(said: string): void;
  /** Shows and says an answer that was made without a sentence of yours. */
  answer(a: Answer): void;
  /** Is a question open, or are you two talking? Then what can wait should wait. */
  busy(): boolean;
  ctx(): Ctx;
};

export type Extra = {
  /** Quick and without side effects: is this sentence for me? */
  hears(said: string): boolean;
  /** null: after all not. */
  answer(said: string, ctx: Ctx): Promise<Answer | null>;
  /** Runs while the app does, on the tablet only. Returns how to stop. */
  listen?(h: Hooks): () => void;
};

/** What was said without "Hey Ultron, bitte …" and the full stop, one space between words. Capitals stay. */
export const bare = (said: string): string =>
  said.trim().replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]*(?:(?:hey|ok|okay|hallo)[\s,]+)?(?:ultron[\s,.!:]+)?(?:(?:bitte|mal|eben|und|jetzt|dann)[\s,]+)*/iu, '')
    .replace(/(?:[\s,]+(?:bitte|ultron|danke))*[\s.!?]*$/iu, '');
