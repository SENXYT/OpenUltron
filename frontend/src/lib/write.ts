/**
 * "Schreib in Notes eine Einkaufsliste mit …", "Schreib hier: …", "Schreib in WhatsApp: …": the text goes into Samsung Notes or
 * into the box of another app (WritePlugin.kt). It is never sent: that stays with you. Your own words need no AI; only a text you
 * want composed, or a list without commas that can't be told apart, asks one.
 */
import { invoke } from '@tauri-apps/api/core';

export type Writing = {
  app: string; // 'notes', 'hier' or the app's name as you said it
  title?: string;
  text?: string; // ready without an AI. With *ask* as well: used when no AI answers
  ask?: string; // what the AI has to write
};
export type Written = { ok: boolean; said: string; text: string; copy: boolean };

// ------------------------------------------------------------- understanding
const START = /^[^\p{L}\p{N}]*(?:(?:hey|ok|okay|hallo)[\s,]+)?(?:ultron[\s,.!]+)?(?:(?:bitte|mal|eben|und|jetzt|dann)[\s,]+)*(?:((?:kannst|könntest|würdest|kannste) du)[\s,]+)?/iu;
const END = /(?:[\s,]+(?:bitte|ultron|danke))+[\s.!?]*$/iu;
const F = String.raw`(?:(?:mir|uns|mal|bitte|doch|eben|kurz|schnell|jetzt|einfach|für mich) )*`;
const VERB = String.raw`(?:schreibe?|tippe?|notiere?|verfasse?|erstelle?|mache?|setze?|füge?)`;
const WRITES = String.raw`(?:schreibe?|tippe?|notiere?|verfasse?)`;
const THE = String.raw`(?:(?:der|die|das|den|dem|meine[nmr]?|mein) )?`;
const NOTES = String.raw`(?:(?:in|ins|auf) ${THE}(?:samsung[ -]?)?(?:notes|nodes|notizen|notizbuch|notiz)(?:[ -]?app)?|in (?:eine|ne|einer) (?:neuen? )?notiz|als (?:neue )?notiz)`;
const INTO = String.raw`(?: (?:rein|hinein))?`;
const SEP = String.raw`(?:\s*[:,]\s*|\s+)`;
const THERE = String.raw`(?:hier(?: ?(?:rein|hinein|hin))?|(?:da|dort) ?(?:rein|hinein)|in (?:das|dieses|dem|diesem) (?:text ?)?feld(?: hier)?)`;

// Apps by the names people say. Any other name needs "in der App …" or a pause after it ("in Obsidian: …"): else it may be a way of writing.
const APPS: [string, string][] = [
  ['whats ?app(?: business)?', 'WhatsApp'], ['google ?docs|docs|google dokumente?', 'Google Docs'], ['g(?:oogle )?mail', 'Gmail'], ['outlook', 'Outlook'], ['(?:microsoft )?word', 'Word'],
  ['telegram', 'Telegram'], ['signal', 'Signal'], ['(?:google )?keep', 'Google Keep'], ['google notizen', 'Google Notizen'], ['one ?note', 'OneNote'], ['evernote', 'Evernote'], ['notion', 'Notion'],
  ['discord', 'Discord'], ['instagram|insta', 'Instagram'], ['(?:facebook )?messenger', 'Messenger'], ['facebook', 'Facebook'], ['snapchat', 'Snapchat'], ['threema', 'Threema'], ['slack', 'Slack'],
  ['(?:microsoft )?teams', 'Teams'], ['google messages', 'Messages'], ['chat ?gpt', 'ChatGPT'], ['chrome', 'Chrome'], ['trello', 'Trello'], ['todoist', 'Todoist'],
];
const APP = String.raw`(?:in|auf|bei) ${THE}(?:app )?(${APPS.map(([p]) => p).join('|')})(?:[ -]app)?`;
const OTHER = String.raw`in (?:(?:der|die) app ([\p{L}\p{N}.&+-]{2,30})|${THE}([\p{L}\p{N}.&+-]{2,30}(?: [\p{L}\p{N}.&+-]{2,30}){0,2}?)(?:[ -]app)?(?=\s*:))`;
/** "in Stichpunkten: …", "in zwei Sätzen: …", "in einer Mail: …": how to write, not where. And your diary is for Ultron alone. */
const NOT_APP = /(?:^|\s)(?:\p{L}+isch|deutsch|.*(?:satz|sätze|wort|wörter|worte|zeile|punkt|absatz|absätze|buchstabe|reim|vers|sprache|stil|form)\p{L}*|kurz\p{L}*|schön\p{L}*|einfach\p{L}*|ruhe|zukunft|eine[mnrs]?|ein|kein\p{L}*|deine\p{L}*|ich|du|etwa|\p{L}*tagebuch\p{L}*|\d+|zwei|drei|vier|fünf|zehn)(?:\s|$)/iu;

const all = (p: string) => new RegExp(`^(?:${p})$`, 'isu');
const NOTE = String.raw`(?:(?:eine|ne|'ne|die) )?(?:(?:neue|kurze|kleine|schnelle) )?notiz`;
/** Where, then what: the first that fits the whole sentence. A sentence with the place in the middle or at its end has two parts. */
const PLACES: { p: RegExp; at: (m: RegExpMatchArray) => { app: string; what: string; colon?: boolean } | null }[] = [
  { p: all(String.raw`${WRITES} ${F}${THERE}${INTO}(\s*[:,]\s*|\s+)(.+)`), at: (m) => (/^(?:nicht|kein\p{L}*|nie|weniger|mehr|weiter|keine?)(?!\p{L})/iu.test(m[2]) ? null : { app: 'hier', what: m[2], colon: m[1].includes(':') }) },
  { p: all(String.raw`${WRITES} ${F}(.+?) (?:hier ?(?:rein|hinein|hin)|(?:da|dort) ?(?:rein|hinein)|in (?:das|dieses|dem|diesem) (?:text ?)?feld)`), at: (m) => ({ app: 'hier', what: m[1] }) },
  { p: all(String.raw`${VERB} ${F}${NOTES}${INTO}(\s*[:,]\s*|\s+)(.+)`), at: (m) => ({ app: 'notes', what: m[2], colon: m[1].includes(':') }) },
  { p: all(String.raw`${VERB} ${F}(.+?) ${NOTES}(?:\s*[:,]\s*|\s+)((?:mit|und zwar|dass|über|wegen|für|an|auf der) .+|(?<=[:,]\s*).+)`), at: (m) => ({ app: 'notes', what: `${m[1]} ${m[2]}` }) },
  { p: all(String.raw`${VERB} ${F}((?:eine?n?|ne|nen|die|meine) [\p{L} -]*?(?:liste|zettel)) ${NOTES}(?:\s*[:,]\s*|\s+)(.+)`), at: (m) => ({ app: 'notes', what: `${m[1]}: ${m[2]}` }) },
  { p: all(String.raw`${VERB} ${F}(.+?),? ${NOTES}${INTO}`), at: (m) => ({ app: 'notes', what: m[1] }) },
  { p: all(String.raw`(?:mache?|erstelle?|schreibe?|lege?|notiere?) ${F}${NOTE}(?: an)?(\s*[:,]\s*|\s+)(?!(?:in|im|an|auf|von|aus|vor|zur?|weg|löschen|lauter)(?: |$))(.+)`), at: (m) => ({ app: 'notes', what: m[2], colon: m[1].includes(':') }) },
  { p: all(String.raw`(?:neue notiz${SEP}|notiz\s*[:,]\s*)(.+)`), at: (m) => ({ app: 'notes', what: m[1], colon: true }) },
  { p: all(String.raw`notiere? ${F}(?!(?:dir|euch|in|im|ins|auf|bei|an)(?!\p{L}))[:,]?\s*(.+)`), at: (m) => ({ app: 'notes', what: m[1], colon: true }) },
  { p: all(String.raw`schreibe? ${F}auf\s*[:,]\s*(.+)`), at: (m) => ({ app: 'notes', what: m[1], colon: true }) },
  { p: all(String.raw`${WRITES} ${F}${APP}${INTO}(\s*[:,]\s*|\s+)(.+)`), at: (m) => ({ app: known(m[1]), what: m[3], colon: m[2].includes(':') }) },
  { p: all(String.raw`${WRITES} ${F}((?:eine?n?|ne|nen) .+?) ${APP}((?:\s*[:,]\s*|\s+).+)?`), at: (m) => ({ app: known(m[2]), what: `${m[1]}${m[3] ?? ''}` }) },
  { p: all(String.raw`${WRITES} ${F}${OTHER}${INTO}(\s*[:,]\s*|\s+)(.+)`), at: (m) => (NOT_APP.test(m[1] ?? m[2]) ? null : { app: m[1] ?? m[2], what: m[4], colon: m[3].includes(':') }) },
];
const known = (said: string) => APPS.find(([p]) => all(p).test(said))?.[1] ?? said;

/** What you want written and where, or null when it is about something else. */
export function parseWriting(said: string): Writing | null {
  const lead = said.trim().match(START)!;
  const words = said.trim().slice(lead[0].length).replace(/\s+/g, ' ');
  let text = words.replace(END, '').trim();
  const thanks = words.slice(text.length).replace(/[\s,]*ultron/i, '');
  // "kannst du in Notes eine Liste mit Milch schreiben": the verb comes last.
  if (lead[1]) {
    const last = text.replace(/[.?!]+$/, '').match(/^(.+) (?:rein|hinein|auf|ein|an)?(schreib|tipp|notier|verfass|erstell|mach|setz)en$/iu);
    const early = text.match(/^([^:,]+) (schreib|tipp|notier|verfass|erstell|mach|setz)en(\s*[:,].+|\s+dass .+)$/isu);
    if (early) text = `${early[2]} ${early[1]}${early[3]}`;
    else if (last) text = `${last[2]} ${last[1]}`;
  }
  for (const { p, at } of PLACES) {
    const m = text.match(p);
    if (!m) continue;
    const place = at(m);
    const what = place?.what.replace(/^[\s:,]+/, '').trim();
    if (!place || !what || !/[\p{L}\p{N}]/u.test(what)) return null;
    const got = { app: place.app, ...content(what, !!place.colon, place.app === 'notes') };
    // In a message the "bitte" at the end is part of it: "Schreib hier: Ruf mich an, bitte."
    if (got.app !== 'notes' && got.text && !got.ask && !got.title && text.endsWith(what)) got.text += thanks;
    return got;
  }
  return null;
}

const big = (s: string) => s.replace(/^(\P{L}*)(\p{L})/u, (_, a: string, b: string) => a + b.toLocaleUpperCase('de'));
const LIST = /^(?:(?:eine[nr]?|ne|'ne|nen|meine[nr]?|die|den) )?(?:(?:neuen?|kurze|kleinen?) )?((?:to[- ]?do|[\p{L}-]+)[ -]?liste|liste|(?:einkaufs|merk)[ -]?zettel)(?![\p{L}])(?:(?:\s*[:,]\s*|\s+)(.+))?$/isu;
const WITH = /^(?:und zwar |da(?:rauf|zu) |drauf |auf der steht )?(?:mit |aus )?(?:folgendem |folgenden sachen )?[:,]?\s*/iu;
const KIND = String.raw`\p{L}*(?:brief|mail|nachricht|sms|gedicht|text|geschichte|absatz|zusammenfassung|einladung|entschuldigung|kündigung|bewerbung|antwort|rede|witz|spruch|sprüche|glückwunsch|plan|rezept|aufsatz|schreiben|beschwerde|anleitung|beitrag|post|kommentar|satz|sätze|übersicht|erklärung|lied|vorlage|idee|ideen|dankeschön|beschreibung)`;
const COMPOSE = new RegExp(String.raw`^(?:(?:eine?[nrs]?|nen|ne|paar|ein paar|drei|zwei|fünf|zehn|\d+) )(?:[\p{L}-]+ ){0,3}?${KIND}(?!\p{L})`, 'iu');
const ABOUT = /^(?:eine?[nrs]?|nen|ne) .*(?<!\p{L})(?:über|wegen|dass|zum thema)(?!\p{L})|^(?:über|zum thema) |^(?:et)?was (?:über|zu|nettes|schönes|lustiges)(?!\p{L})/iu;
// "Mama, dass ich später komme": who it is for, and what.
const TOLD = /^(?:an )?(?!(?:ich|du|er|sie|es|wir|ihr|man|gut|schön|schade|sag|hoffe|denke|glaube)(?!\p{L}))([\p{L}-]+),? (dass .+)$/iu;

/** Your own words, a list, or a job for the AI. *colon*: you made a pause and then said it, so it is meant word for word. */
function content(what: string, colon: boolean, note: boolean): Omit<Writing, 'app'> {
  const list = what.match(LIST);
  if (list) return items(list[1], (list[2] ?? '').trim(), what);
  // "eine Nachricht: bin gleich da": word for word as well.
  const after = what.match(new RegExp(String.raw`^(?:eine?n? )(?:[\p{L}-]+ )?(?:${KIND}|notiz)(?: an [\p{L} ]{2,30}?)?\s*:\s*(.+)$`, 'isu'))?.[1] ?? what.match(/^an [\p{L} ]{2,30}?\s*:\s*(.+)$/isu)?.[1];
  if (after) return { text: big(after) };
  if (/^dass /i.test(what)) return { text: big(what), ask: `eine kurze ${note ? 'Notiz' : 'Nachricht'}, ${what}` };
  if (!colon) {
    if (COMPOSE.test(what) || ABOUT.test(what)) return { ask: what };
    const told = note ? null : what.match(TOLD);
    if (told) return { ask: `eine kurze Nachricht an ${told[1]}, ${told[2]}` };
  }
  return { text: big(what) };
}

// -------------------------------------------------------------------- lists
const NUMBER = String.raw`\d+(?:[.,/]\d+)?|ein|eine|einen|einem|einer|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf|zwanzig|fünfzig|hundert|halbe[srn]?|halb|anderthalb|paar|mehrere|viele?|etwas|bisschen|dutzend`;
const UNIT = String.raw`l|ml|g|kg|gramm|kilo|kilogramm|pfund|liter|milliliter|stück|stücke|packung|packungen|päckchen|packen|pack|flaschen?|dosen?|gläser|glas|tüten?|becher|beutel|kisten?|kästen|kasten|tafeln?|tuben?|rollen?|bund|scheiben?|netz|netze|schachteln?|stangen?|kartons?|laib|köpfe|kopf|zehen?|mal|x`;
const QUANTITY = new RegExp(`^(?:${NUMBER}|${UNIT}|\\d+(?:[.,]\\d+)?(?:${UNIT}))$`, 'iu');
const NOUN = new RegExp(`^(?!mal$)(?:${UNIT})$`, 'iu');
const LOOKS = /^(?:rot|grün|gelb|weiß|schwarz|braun|frisch|groß|klein|süß|sauer|saur|fettarm|laktosefrei|vegan|vegetarisch|gemischt|gemahlen|gefroren|tiefgekühlt|geräuchert|gerieben|passiert|gehackt|geschält|griechisch|italienisch|französisch|salzig|mild|scharf|trocken|getrocknet|halbfett|haltbar|stark|bunt|neu|bio)(?:e[nrsm]?|er|es)?$|^bio$/iu;
/** Ends of what people buy: enough to see that "milch eier brot" is three things. */
const GOODS = /(?:milch|eier|brot|butter|käse|wurst|schinken|salami|mehl|zucker|salz|pfeffer|öl|essig|reis|nudeln|spaghetti|pasta|kartoffeln|tomaten?|gurken?|paprika|zwiebeln?|knoblauch|karotten?|möhren|salat|äpfel|apfel|bananen?|birnen|orangen|zitronen?|trauben|erdbeeren|beeren|joghurt|quark|sahne|wasser|saft|cola|bier|wein|kaffee|tee|kakao|schokolade|kekse|chips|eis|honig|marmelade|nutella|müsli|haferflocken|fleisch|hähnchen|hackfleisch|hack|fisch|lachs|thunfisch|pizza|brötchen|toast|klopapier|toilettenpapier|küchenrolle|taschentücher|zahnpasta|zahnbürste|shampoo|duschgel|seife|waschmittel|spülmittel|müllbeutel|windeln|katzenfutter|hundefutter|batterien|avocados?|brokkoli|spinat|pilze|champignons|mais|bohnen|erbsen|linsen|mozzarella|feta|tofu|margarine|senf|ketchup|mayo|mayonnaise|gewürze|kräuter|nüsse|mandeln|hefe|backpulver|limo|sprudel|getränke)$/iu;
// "mit Eiern und Äpfeln": on the list they are Eier and Äpfel. Most plurals stay as they are.
const PLURAL: Record<string, string> = { eiern: 'eier', äpfeln: 'äpfel', säften: 'säfte', getränken: 'getränke', keksen: 'kekse', pilzen: 'pilze', kräutern: 'kräuter', nüssen: 'nüsse', broten: 'brote', würsten: 'würste', fischen: 'fische', gewürzen: 'gewürze', salaten: 'salate', taschentüchern: 'taschentücher', geschenken: 'geschenke' };
const plural = (word: string) => {
  const end = Object.keys(PLURAL).find((p) => word.toLowerCase().endsWith(p));
  if (!end) return word;
  const swap = PLURAL[end];
  return word.slice(0, -end.length) + (/^\p{Lu}/u.test(word.slice(-end.length)) ? big(swap) : swap);
};
/** One thing on the list: "einer Packung nudeln" is "Eine Packung nudeln". */
function thing(said: string, dative: boolean): string {
  const s = said.replace(/^(?:und|noch|auch|dann|mit) /i, '').replace(/^(?:der|die|das|dem|den) /i, '').replace(/^einem /i, 'ein ').replace(/^einer /i, 'eine ').replace(/[\s.,;:!?]+$/, '').trim();
  const words = s.split(' ').map((w) => (dative ? plural(w) : w));
  // Speech often comes in small letters: the goods themselves are nouns.
  return big(words.map((w) => (GOODS.test(w) || (w.length > 2 && NOUN.test(w)) ? big(w) : w)).join(' '));
}

/** Cuts words without commas into things: "zwei liter milch eier" is two. sure: every one of them is known. */
function cut(said: string): { parts: string[]; sure: boolean } {
  const parts: string[] = [];
  let open: string[] = [];
  let sure = true;
  for (const word of said.split(' ').filter(Boolean)) {
    open.push(word);
    if (QUANTITY.test(word) || LOOKS.test(word)) continue;
    if (!GOODS.test(plural(word))) sure = false;
    parts.push(open.join(' '));
    open = [];
  }
  if (open.length) { parts.push(open.join(' ')); sure = false; }
  return { parts, sure: sure || parts.length < 2 };
}

const heading = (name: string) => (/^to[- ]?do/i.test(name) ? 'To-do-Liste' : big(name.replace(/ (?=liste|zettel)/i, '').replace(/ (?=zettel)/i, '').toLocaleLowerCase('de')));
const page = (title: string, parts: string[]) => [title, ...parts.map((p) => `- ${p}`)].join('\n');

function items(name: string, rest: string, what: string): Omit<Writing, 'app'> {
  const title = heading(name);
  if (!rest) return { title, text: title };
  // "eine Einkaufsliste für Lasagne", "eine Liste der zehn höchsten Berge": the AI has to think of it.
  if (/^(?:für|zum|zur|von|über|der|aller|fürs|was|wie) /iu.test(rest)) return { title, ask: what };
  const dative = /^(?:(?:und zwar|darauf|drauf) )?mit /iu.test(rest);
  const said = rest.replace(WITH, '').replace(/[.!?]+$/, '');
  const commas = /[,;\n]/.test(said);
  const chunks = said.replace(/(\d),(\d)/g, '$1\u0001$2').split(/\s*[,;\n]\s*(?:und |sowie )?|\s+(?:und|sowie)\s+(?:dann |noch |auch )*/iu).map((c) => c.replace(/\u0001/g, ',').trim()).filter(Boolean);
  const shops = /^(?:einkauf|lebensmittel)/i.test(title);
  // "eine Liste mit zehn guten Filmen": one thing, and no list of yours.
  if (!shops && chunks.length === 1 && !/^(?:pack|to-do|aufgaben|merk)/i.test(title) && (said.includes(' ') || dative)) return { title, ask: what };
  const cuts = commas ? chunks.map((c) => ({ parts: [c], sure: true })) : chunks.map(cut);
  const text = page(title, cuts.flatMap((c) => c.parts).map((p) => thing(p, dative)).filter(Boolean));
  return cuts.every((c) => c.sure) ? { title, text } : { title, text, ask: said };
}

// -------------------------------------------------------------------- the AI
const ONLY = 'Antworte nur mit dem Text selbst: keine Einleitung, keine Erklärung, kein Markdown, keine Anführungszeichen darum.';
const composing = (ask: string) => `Schreib auf Deutsch, was der Nutzer in eine App schreiben lässt. Auftrag: „${ask}“. ${ONLY} Bei einer Mail keine Betreffzeile. Bei einer Liste je Zeile ein Punkt mit „- “. Erfinde keine Namen, Adressen oder Daten.`;
const cutting = (ask: string) => `Das sind mehrere Dinge für eine Liste, ohne Kommas gesprochen: „${ask}“. Trenne sie: ein Ding je Zeile. Mengen und Eigenschaften bleiben beim Ding („Zwei Liter Milch“). Lass nichts weg und füge nichts hinzu. ${ONLY}`;

/** What models add although they were asked not to. */
function plain(reply: string): string {
  let t = reply.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  t = t.replace(/^```[\w-]*\n([\s\S]*?)\n?```$/, '$1').replace(/^(?:(?:klar|gerne?|natürlich|okay)[!,.:]?\s*)?(?:hier (?:ist|kommt|sind)|das ist)[^\n]{0,80}:\s*\n+/iu, '');
  t = t.replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/^#{1,6} +/gm, '').replace(/^\* +/gm, '- ').trim();
  return t.replace(/^[„“"»]([^„“”"«»]+)[“”"«]$/su, '$1').trim();
}

const letters = (s: string) => s.toLocaleLowerCase('de').replace(/[^\p{L}\p{N}]/gu, '');
/** The AI's cuts, or null when it changed the words: then ours are the safer ones. */
function cutByAi(reply: string, said: string): string[] | null {
  const parts = plain(reply).split('\n').map((l) => l.replace(/^\s*(?:[-•*–]|\d+[.)])\s+/, '').trim()).filter(Boolean);
  const of = (s: string) => letters(s.replace(/(?<!\p{L})(?:und|sowie|noch|auch|dann)(?!\p{L})/giu, ''));
  return parts.length && of(parts.join(' ')) === of(said) ? parts : null;
}

// ----------------------------------------------------------------- doing it
export const NO_WORDS = 'Mir ist gerade kein Text gelungen, weil keine KI geantwortet hat. Versuch es gleich noch einmal.';
const COPY = 'Du kannst den Text hier kopieren.';
/** What each answer of WritePlugin.kt means. */
function told(state: string, w: Writing): string {
  const notes = w.app === 'notes';
  const where = notes ? 'Notes' : w.app;
  const here = w.app === 'hier';
  switch (state) {
    case 'done': return notes ? `${w.title ? `Deine ${w.title.replace(/zettel$/, 'liste')}` : 'Der Text'} steht in Notes.` : `Der Text steht ${here ? 'im Feld' : `in ${where}`}. Gesendet habe ich nichts.`;
    case 'sent': return notes ? 'Ich habe Notes geöffnet und den Text übergeben. Schau bitte kurz nach.' : 'Ich habe den Text eingesetzt, konnte es aber nicht prüfen. Schau bitte kurz nach.';
    case 'noservice': return `Dafür muss in Androids Bedienungshilfen „Ultron Pilot“ eingeschaltet sein. ${COPY}`;
    case 'nofield': return `Ich habe kein Feld zum Schreiben gefunden. ${COPY}`;
    case 'self': return `Öffne zuerst die App, in die ich schreiben soll, und sag es dann noch einmal. ${COPY}`;
    case 'blocked': return 'In Apps für Geld, Passwörter und Berechtigungen schreibe ich nicht.';
    case 'password': return 'Passwörter, Codes und Kartennummern schreibe ich nicht. Das machst du bitte selbst.';
    case 'noapp': return `${notes ? 'Samsung Notes' : `Eine App namens ${where}`} finde ich auf diesem Tablet nicht. ${COPY}`;
    case 'locked': return 'Das Tablet ist gesperrt. Entsperre es zuerst, dann schreibe ich.';
    case 'stopped': return 'Okay, ich habe aufgehört.';
    case 'busy': return `Pilot arbeitet gerade noch. Halte ihn zuerst an. ${COPY}`;
    case 'behind': return `Das geht aus dem Hintergrund erst, wenn du „Über anderen Apps einblenden“ erlaubst: Einstellungen, Hintergrund. ${COPY}`;
    default: return `Das Schreiben${here ? '' : ` in ${where}`} hat nicht geklappt. ${COPY}`;
  }
}

/** The words themselves: yours, or what the AI made of them. '' when none answered. */
export async function wording(w: Writing, compose: (ask: string) => Promise<string>): Promise<string> {
  if (!w.ask) return w.text ?? '';
  const cuts = !!w.title && !!w.text; // only the commas are missing
  const reply = await compose((cuts ? cutting : composing)(w.ask)).catch(() => '');
  if (!cuts) return plain(reply) || (w.text ?? '');
  const parts = cutByAi(reply, w.ask);
  return parts ? page(w.title!, parts.map((p) => thing(p, true))) : w.text!;
}

/** Writes it. *compose* asks the AI and gives plain text, '' when none answered. */
export async function write(w: Writing, compose: (ask: string) => Promise<string>, signal: AbortSignal): Promise<Written> {
  let text = w.text ?? '';
  const stopped = () => ({ ok: false, said: told('stopped', w), text, copy: false });
  if (signal.aborted) return stopped();
  if (w.ask) {
    const words = await wording(w, compose);
    if (signal.aborted) return stopped();
    text = words;
  }
  if (!text.trim()) return { ok: false, said: NO_WORDS, text: '', copy: false };
  const halt = () => void invoke('plugin:ultronwrite|halt').catch(() => undefined);
  signal.addEventListener('abort', halt);
  let state: string;
  try {
    state = (await (w.app === 'notes'
      ? invoke<{ state: string }>('plugin:ultronwrite|notes', { title: w.title ?? '', text })
      : invoke<{ state: string }>('plugin:ultronwrite|type', { app: w.app === 'hier' ? '' : w.app, text }))).state;
  } catch {
    state = 'failed';
  } finally {
    signal.removeEventListener('abort', halt);
  }
  return { ok: state === 'done', said: told(state, w), text, copy: !['done', 'stopped'].includes(state) };
}

/** Puts it on the clipboard, for the card. */
export const copyText = (text: string): Promise<boolean> => invoke<{ state: string }>('plugin:ultronwrite|copy', { text }).then((r) => r.state === 'done', () => false);
