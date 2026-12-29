/**
 * What is private never leaves the tablet: only Gemma answers it, also when it can't, and nothing is
 * looked up on the web for it. That goes for later questions too: an online AI never sees these lines
 * of the talk (forCloud).
 */
export type Turn = { role: string; content: string; private?: boolean };

// Little words before it: "Hey, Ultron, also das ist privat: …", "Fürs Tagebuch: …".
const START = /^(?:[^\p{L}]*(?:hey|hallo|hi|ok|okay|ultron|bitte|also|so|ja|nein|äh|ähm|hm|das|hier|ist|jetzt|mal|für|fürs|ins|mein|meine|liebes|eine?|neuer?|neues|ganz|streng|aber|und)(?!\p{L}))*[^\p{L}]*/iu;
const WORDS = /^(?:privat|private (?:notiz|nachricht|frage|sache|gedanken)|privater (?:gedanke|eintrag|chat)|vertraulich|geheim|unter uns|nur (?:für dich|auf dem tablet|mit gemma)|tagebuch(?:eintrag|notiz)?)(?![\p{L}\p{N}])/iu;
// "…, das ist privat", "Das bleibt unter uns: …"
const SAID = /(?<!\p{L})(?:(?:das|es|dies)(?: hier)? (?:ist|bleibt|bleibe?|soll)|(?:bleibt|behandle? (?:das|es)|behalte? (?:das|es)))(?: (?:aber|bitte|ganz|streng|jetzt|alles|nur))* (?:privat|geheim|vertraulich|unter uns|für dich)(?!\p{L})/iu;
const DIARY = /(?<!\p{L})tagebuch(?:s|es|eintrag\p{L}*|einträge\p{L}*)?(?!\p{L})/iu;
// "Was ist ein Tagebuch?", "Das Tagebuch der Anne Frank": about diaries, not yours. When in doubt it is yours.
const MINE = /(?<!\p{L})(?:mein\p{L}*|ins?|im|liebes|neuer?|schreib\p{L}*|notier\p{L}*|lies|zeig\p{L}*)(?!\p{L})/iu;

const ABOUT = /(?<!\p{L})eine?[ms]?s? (?:\p{L}+ )?tagebuch|tagebuch(?:s|es)? (?:der|des|von) (?!mir)/iu;

export function isPrivate(said: string): boolean {
  const text = said.trim().replace(START, '');
  return WORDS.test(text) || SAID.test(said) || (DIARY.test(said) && (MINE.test(said) || !ABOUT.test(said)));
}

/** The talk an online AI may see. */
export const forCloud = (talk: Turn[]): { role: string; content: string }[] =>
  talk.filter((t) => !t.private).map(({ role, content }) => ({ role, content }));

export const forGemma = (talk: Turn[]): { role: string; content: string }[] => talk.map(({ role, content }) => ({ role, content }));
