/** "Ich habe eine 2 plus in Mathe", "Wie ist mein Schnitt?": the grades by voice. */
import { abitur, addGrade, asPoints, average, courseShelf, gradeShelf, KINDS, number, sayGrade, standings, type Grade, type Kind, type Standing } from '../school/grades';
import { fullName, isSubject, sameSubject } from '../school/plan';
import { stamp } from './tasks';
import { bare, type Answer, type Extra } from './types';

const own = (said: string, next?: Answer['next']): Answer => ({ said, own: true, ...(next && { next, soft: true }) });
const NUMBERS = ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn'];
/** A bare digit is only a grade where one can stand: not "am 3. Januar", "Raum 5", "zwei Hefte". */
const BEFORE = /(?<!\p{L})(?:am|um|in|im|raum|der|den|dem|vom|bis|ab|nach|vor|für|seite|nr\.?|nummer|kapitel|klasse|lektion|unit|gegen|noch|platz|gruppe|kurs|bei|beim|gk|lk)\s*$/iu;
const AFTER = /^\s*(?:$|[,;!)]|\.(?!\s*\p{L})|(?:in|im|auf (?:die|meine|den)|für|bei|beim|bekommen|gekriegt|geschrieben|zurück\p{L}*|raus|kassiert|geschafft|mündlich|schriftlich|als|und|aus|mit|gehabt|ein)(?!\p{L}))/iu;
const THROWN = /(?<!\p{L})(?:geworfen|geschossen|gespielt|gewonnen|verloren|abstand|vorsprung|rückstand)(?!\p{L})/iu;
const N = String.raw`(\d{1,2}|${NUMBERS.join('|')}|einen?|einem)`;
const toNumber = (s: string) => (/^\d/.test(s) ? Number(s) : /^eine/i.test(s) ? 1 : NUMBERS.indexOf(s.toLowerCase()));
const POINTS = new RegExp(String.raw`(?<![\p{L}\d])${N} (?:noten)?punkte?n?(?!\p{L})`, 'iu');
const GRADE = new RegExp(String.raw`(?<![\p{L}\d.,])(?:eine?r? )?(?:(glatte|gute|schwache|knappe) )?([1-6]|eins|zwei|drei|vier|fünf|sechs)(?:er)?(?: ?(plus|minus|\+|-))?(?![\p{L}\d]|[.,:]\d)`, 'iu');
const KIND: [RegExp, Kind][] = [
  [/(?<!\p{L})(?:mündlich\p{L}*|mitarbeit|sonstige\p{L}* mitarbeit|somi)(?!\p{L})/iu, 'oral'],
  [/(?:klausur|klassenarbeit|(?<!mit)arbeit|schriftlich|schulaufgabe)(?!\p{L})/iu, 'written'],
  [/(?:test|referat|präsentation|vokabeltest|hausaufgabe|projekt|vortrag|abfrage|protokoll|praktisch)(?!\p{L})/iu, 'other'],
];
export const kindOf = (said: string): Kind | undefined => KIND.find(([p]) => p.test(said))?.[1];

const TELL = /^(?:ich (?:habe|hab|bekam|kriegte)|(?:heute|gestern) (?:habe|hab) ich|(?:in|im) .+ (?:habe|hab) ich|neue note|note|trag\p{L}*|notier\p{L}*|schreib\p{L}* .*note|es gab)(?!\p{L})/iu;
const NOT = /(?<!\p{L})(?:hausaufgaben? auf|fragen?|stunden?|seiten?|uhr|aufgaben|minuten|freunde|lehrer|bücher|kurse?|mal|leute|tage|wochen)(?!\p{L})/iu;
/** The subject in "in der Mathe-Klausur", "in Mathe", "Mathearbeit". */
function subjectIn(said: string): string | null {
  const words = said.replace(/[-–]/g, ' ').replace(/(\p{L}{3,}?)(klausur|arbeit|test|note|referat)(?!\p{L})/giu, '$1 $2').split(/[\s,.:]+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const two = `${words[i]} ${words[i + 1] ?? ''}`.trim();
    if (/^(?:religion|philosophie|spiel)$/iu.test(words[i + 1] ?? '') && isSubject(two)) return fullName(two);
    // "D", "ge", "in": too short to be sure in a sentence
    if (words[i].length > 2 && !/^(?:rel|lit|eng|kun)$/iu.test(words[i]) && isSubject(words[i])) return fullName(words[i]);
  }
  return null;
}
export type Told = { subject: string; points: number; kind?: Kind };
/** A grade in that sentence? */
export function readGrade(said: string): Told | null {
  const s = bare(said);
  if (!TELL.test(s) || NOT.test(s) || s.length > 140) return null;
  const subject = subjectIn(s);
  if (!subject) return null;
  const p = s.match(POINTS);
  if (p) {
    if (THROWN.test(s)) return null;
    const points = toNumber(p[1]);
    return points >= 0 && points <= 15 ? { subject, points, kind: kindOf(s) } : null;
  }
  const g = [...s.matchAll(new RegExp(GRADE.source, 'giu'))].find((m) => !BEFORE.test(s.slice(0, m.index)) && AFTER.test(s.slice(m.index + m[0].length)));
  if (!g || THROWN.test(s)) return null;
  const sign = g[3] ? (/plus|\+/i.test(g[3]) ? '+' : '-') : /schwache|knappe/i.test(g[1] ?? '') ? '-' : /gute/i.test(g[1] ?? '') ? '+' : '';
  return { subject, points: asPoints(toNumber(g[2]), sign), kind: kindOf(s) };
}

const about = (s: Standing, at = '') => `${number(s.points)} Punkte${at}, das ist eine ${sayGrade(Math.round(s.points))}`;
const FULL = 'Das konnte ich nicht speichern, der Speicher ist voll.';
/** Writes it down and says so. Without "mündlich" it counts as an exam, until you say otherwise. */
export function tellGrade(t: Told, day = stamp(new Date(), false)): Answer {
  const kind = t.kind ?? 'written';
  const g = addGrade({ subject: t.subject, points: t.points, kind, day });
  if (!g) return own(FULL);
  const now = standings().find((s) => sameSubject(s.subject, t.subject))!;
  const said = `Eingetragen: ${t.subject}, ${t.points} Punkte, also ${sayGrade(t.points)}, als ${KINDS[kind]}.${now.grades.length > 1 ? ` Dein Schnitt in ${t.subject}: ${about(now)}.` : ''}`;
  return own(t.kind ? said : `${said} War es keine Klausur, sag „mündlich“ oder „Test“.`, async (then) => {
    const q = bare(then);
    if (/^(?:nein[\s,]+)?(?:lösch\p{L}*|vergiss|entfern\p{L}*|rückgängig|doch nicht)/iu.test(q)) return own(gradeShelf.save(gradeShelf.read().filter((x) => x.id !== g.id)) ? 'Okay, die Note ist wieder weg.' : FULL);
    const other = q.split(' ').length <= 5 ? kindOf(q) : undefined;
    if (!other) return null;
    return own(gradeShelf.save(gradeShelf.read().map((x): Grade => (x.id === g.id ? { ...x, kind: other } : x))) ? `Okay, zählt als ${KINDS[other]}.` : FULL);
  });
}

const SHOW = /^(?:zeige?|öffne) (?:mir )?(?:bitte )?(?:meine |die )?(?:noten|notenübersicht|zensuren)(?: an)?$/iu;
const AVERAGE = /^(?:(?:wie|was) (?:ist|sind|wäre)|sag mir|nenn\p{L}* mir) (?:(?:gerade|jetzt|aktuell|denn) )*(?:mein(?:e)?|der|die) (?:(?:aktuelle[rn]?|gesamte[rn]?) )?(?:(\p{L}+)[- ]?)?(?:noten)?(?:schnitt|durchschnitt|noten?|punkte)(?: (?:in|im) (.+))?$|^(?:wie|wo) steh(?:e)? ich (?:(?:gerade|jetzt|aktuell) )*(?:in|im) (.+)$/iu;
const ABI = /(?<!\p{L})(?:abi|abitur)(?:[- ]?(?:schnitt|note|punkte|durchschnitt))?(?!\p{L})/iu;
const ASKS = /^(?:wie|was|welche[ns]?|mit welche[mr])(?!\p{L})/iu;

function sayAll(): string {
  const all = standings();
  const a = average(all);
  if (!a) return 'Du hast noch keine Noten eingetragen. Sag zum Beispiel: „Ich habe 11 Punkte in der Mathe-Klausur“.';
  const sorted = [...all].sort((x, y) => y.points - x.points);
  const ends = all.length > 2 ? ` Am besten läuft ${sorted[0].subject}, am schwächsten ${sorted[sorted.length - 1].subject}.` : '';
  return `Dein Schnitt ist ${number(a.grade)}, das sind ${number(a.points)} Punkte in ${all.length === 1 ? 'einem Fach' : `${all.length} Fächern`}.${ends}`;
}
export function sayAbitur(): string {
  const a = abitur();
  if (!a) return sayAll();
  const lk = courseShelf.read().some((c) => c.advanced) ? '' : ' Welche Fächer Leistungskurse sind, kannst du bei den Noten einstellen.';
  return a.grade === null
    ? `Mit den Noten von jetzt wären es etwa ${a.points} von 900 Punkten. Das reicht noch nicht, du brauchst 300.${lk}`
    : `Wenn es so weitergeht, wäre dein Abi etwa ${number(a.grade)}, mit rund ${a.points} von 900 Punkten. Das ist nur geschätzt.${lk}`;
}

type Want = { do: 'add'; told: Told } | { do: 'show' | 'all' | 'abi' } | { do: 'one'; subject: string };
function parse(said: string): Want | null {
  const s = bare(said);
  if (SHOW.test(s)) return { do: 'show' };
  if (ASKS.test(s) && ABI.test(s) && /(?:schnitt|note|punkte|wird|wäre|steh)/iu.test(s) && s.split(' ').length <= 9 && /(?<!\p{L})(?:mein\p{L}*|ich|abischnitt|abinote)(?!\p{L})/iu.test(s)) return { do: 'abi' };
  const m = s.match(AVERAGE);
  if (m) {
    const what = (m[2] ?? m[3] ?? m[1] ?? '').trim();
    if (!what || /^(?:aktuelle[rn]?|gesamt|noten)$/iu.test(what)) return m[3] ? null : { do: 'all' };
    return isSubject(what) ? { do: 'one', subject: fullName(what) } : null;
  }
  const told = readGrade(said);
  return told && { do: 'add', told };
}

export const grades: Extra = {
  hears: (said) => !!parse(said),
  async answer(said, ctx) {
    const w = parse(said);
    if (!w) return null;
    if (w.do === 'add') return tellGrade(w.told);
    if (w.do === 'abi') return own(sayAbitur());
    if (w.do === 'one') {
      const s = standings().find((x) => sameSubject(x.subject, w.subject));
      return own(s ? `In ${s.subject} stehst du bei ${about(s, 'n')}. Das sind ${s.grades.length === 1 ? 'eine Note' : `${s.grades.length} Noten`}.` : `In ${w.subject} hast du noch keine Note eingetragen.`);
    }
    if (w.do === 'show') ctx.show('grades');
    return own(sayAll());
  },
};
