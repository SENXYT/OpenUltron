import { parseWriting, type Writing } from '../write';

const LEAD = /^[^\p{L}\p{N}]*(?:(?:hey|ok|okay|hallo|ultron|bitte|mal|jetzt|kannst du|könntest du|mir|privat)[\s,:.!]+)*/iu;
const HAND = String.raw`(?:mein(?:e[nmr]?)? )(?:eigenen? )?(?:hand)?schrift`;
const OPEN = new RegExp(String.raw`^(?:(?:öffne|zeige?|starte|übe|ändere) (?:(?:mir|bitte|mal|jetzt) )*${HAND}(?:en)?|${HAND} (?:öffnen|zeigen|üben|ändern|aufnehmen|einrichten|lernen)|(?:lerne|speichere) ${HAND})$`, 'iu');
const FIRST = new RegExp(String.raw`^(?:schreibe?|verfasse?|mache?) (?:(?:mir|das|bitte|mal) )*(?:in|mit) ${HAND}(\s*[:,]\s*|\s+)(.+)$`, 'isu');
const LAST = new RegExp(String.raw`^(?:schreibe?|verfasse?|mache?) (?:(?:mir|bitte|mal) )*(.+?),? (?:in|mit) ${HAND}(?: (?:auf|schreiben))?$`, 'isu');

/**
 * "Öffne meine Handschrift" or "Schreib in meiner Handschrift: Liebe Oma, …". open: only the page. Otherwise what goes on it:
 * told apart as for Notes, your own words or a text for the AI to write.
 */
export function handWish(said: string): { open: true } | { what: Writing } | null {
  const text = said.trim().replace(LEAD, '').replace(/(?:[\s,]+(?:bitte|danke))?[\s.!?]*$/iu, (end) => (/[.!?]/.test(end) && !/bitte|danke/i.test(end) ? end.trim() : ''));
  const bare = text.replace(/[.!?]+$/, '');
  if (OPEN.test(bare)) return { open: true };
  const first = text.match(FIRST);
  const last = first ? null : bare.match(LAST);
  if (first && /^(?:auf|bitte|rein)$/i.test(first[2].replace(/[.!?]+$/, ''))) return { what: { app: 'notes', last: true } };
  const what = first ? parseWriting(`Schreib in Notes${first[1].includes(':') ? ':' : ''} ${first[2]}`) : last && parseWriting(`Schreib in Notes ${last[1]}`);
  return what ? { what } : null;
}
