// How speech-to-text tends to mishear "Ultron". "Ultra" is a word of its own, so it only counts as the first one.
const NAME = String.raw`ultrons?|ultran|altron|alltron|all tron|ul tron|ultra on|ultrun|ultrum|ultram|ul thron`;
const HEY = String.raw`(?:(?:hey|hi|ok|okay|hallo)[\s,]+)?`;
const FIRST = new RegExp(String.raw`^\W*${HEY}(?:${NAME}|ultra)(?![\p{L}])[\s,.!?:]*`, 'iu');
const ANYWHERE = new RegExp(String.raw`(?<![\p{L}])(?:${NAME})(?![\p{L}])`, 'iu');

/**
 * What you said to Ultron: without its name in front, but whole when the name comes later. Cutting there would
 * lose words that matter ("Privat, Ultron, ich habe …"). '' = only its name. null = its name isn't in it.
 */
export function calledWith(said: string): string | null {
  if (FIRST.test(said)) return said.replace(FIRST, '').trim();
  return ANYWHERE.test(said) ? said : null;
}
