/**
 * What is private never leaves the tablet: only Gemma answers it, also when it can't, and nothing is
 * looked up on the web for it. That goes for later questions too: an online AI never sees these lines
 * of the talk (forCloud).
 */
export type Turn = { role: string; content: string; private?: boolean };

const START = /^[^\p{L}]*(?:(?:hey|ok|okay|hallo)\s+)?(?:ultron[\s,.!:]+)?(?:bitte\s+)?/iu;
const WORDS = /^(?:privat|vertraulich|geheim|ganz unter uns|unter uns|nur (?:für dich|auf dem tablet|mit gemma)|(?:liebes |mein )?tagebuch)(?![\p{L}\p{N}])/iu;
const DIARY = /(?<!\p{L})tagebuch(?:s|es|eintrag\p{L}*|einträge\p{L}*)?(?!\p{L})/iu;
// "Was ist ein Tagebuch?", "Das Tagebuch der Anne Frank": about diaries, not yours.
const MINE = /(?<!\p{L})(?:mein\p{L}*|ins?|im|liebes|neuer?|schreib\p{L}*|notier\p{L}*|lies|zeig\p{L}*)(?!\p{L})/iu;

export function isPrivate(said: string): boolean {
  const text = said.trim().replace(START, '');
  return WORDS.test(text) || (DIARY.test(text) && MINE.test(text));
}

/** The talk an online AI may see. */
export const forCloud = (talk: Turn[]): { role: string; content: string }[] =>
  talk.filter((t) => !t.private).map(({ role, content }) => ({ role, content }));

export const forGemma = (talk: Turn[]): { role: string; content: string }[] => talk.map(({ role, content }) => ({ role, content }));
