/**
 * The first whole sentence of a text that is still arriving, so it can be spoken at once.
 * "Am 3. Mai", "z. B.", "Dr. Weber": those dots don't end one.
 */
const END = /^([\s\S]*?(?:[!?…।]|(?<!(?:^|[\s(„"])(?:\d{1,2}|\p{L}|bzw|ca|Dr|evtl|Fr|ggf|Hr|inkl|Mio|Mrd|Nr|Prof|sog|St|Std|Str|Tel|usw|vgl))\.)["“”)]?)(\s+)/iu;

/** [sentence, everything it takes from the text], or null while none is complete. */
export function firstSentence(text: string): [string, number] | null {
  const m = text.match(END);
  return m && [m[1], m[0].length];
}
