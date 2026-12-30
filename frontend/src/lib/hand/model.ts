/** What a sample of your handwriting is. x and y are parts of the square writing field, so its size never matters. */
export type Point = [x: number, y: number, pressure: number, ms: number]; // ms: since the stroke began
export type Stroke = Point[];
export type Variant = Stroke[]; // one way you wrote a character
export type Samples = Record<string, Variant[]>;

/** The guide lines of the field, from its top edge. */
export const LINES = { top: 0.22, mid: 0.4, base: 0.68, low: 0.9 };
export const WANTED = 3; // times you write each character
export const MOST = 5;

export const GROUPS: [name: string, chars: string[]][] = [
  ['Kleinbuchstaben', [...'abcdefghijklmnopqrstuvwxyz']],
  ['Großbuchstaben', [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']],
  ['Umlaute und ß', [...'äöüÄÖÜß']],
  ['Zahlen', [...'0123456789']],
  ['Satzzeichen', [...'.,;:!?-()„“\'/+=%€&@']],
];
export const ALL = GROUPS.flatMap(([, chars]) => chars);

const NAMES: Record<string, string> = {
  '.': 'Punkt', ',': 'Komma', ';': 'Strichpunkt', ':': 'Doppelpunkt', '!': 'Ausrufezeichen', '?': 'Fragezeichen', '-': 'Bindestrich', '(': 'Klammer auf', ')': 'Klammer zu',
  '„': 'Anführungszeichen unten', '“': 'Anführungszeichen oben', "'": 'Apostroph', '/': 'Schrägstrich', '+': 'Plus', '=': 'Gleich', '%': 'Prozent', '€': 'Euro', '&': 'Und-Zeichen', '@': 'At-Zeichen', ß: 'Eszett',
};
/** "Kleines l", "Großes I", "Zahl 0": alone they look the same. */
export const nameOf = (c: string) => NAMES[c] ?? (/\d/.test(c) ? `Zahl ${c}` : c === c.toLowerCase() ? `Kleines ${c}` : `Großes ${c}`);

const HINTS: Record<string, string> = {
  '„': 'Unten auf der Grundlinie, wie zwei Kommas. Sieht aus wie eine kleine 99.',
  '“': 'Oben an der Oberlinie. Sieht aus wie eine kleine 66.',
  "'": 'Ein kurzer Strich oben an der Oberlinie.',
  ',': 'Beginnt auf der Grundlinie und geht ein Stück darunter.',
  ';': 'Der untere Teil geht ein Stück unter die Grundlinie.',
  '-': 'Ein kurzer Strich in der Mitte, zwischen Mittellinie und Grundlinie.',
  '.': 'Genau auf die Grundlinie.',
};
export const hintOf = (c: string) =>
  HINTS[c] ?? (/[gjpqy]/.test(c) ? 'Der Bogen geht bis zur unteren Linie.' : /[acemnorsuvwxz]/.test(c) ? 'Zwischen Mittellinie und Grundlinie.' : /[ÄÖÜ]/.test(c) ? 'Die Punkte dürfen über die Oberlinie.' : /[A-Z\d]/.test(c) ? 'Von der Oberlinie bis zur Grundlinie.' : 'Steht auf der Grundlinie.');

/** Only a dot where a letter should be: a palm, or a slip of the pen. */
export function tooSmall(c: string, v: Variant): boolean {
  if ('.,:;\'„“-'.includes(c) || !v.length) return false;
  const xs = v.flat().map((p) => p[0]);
  const ys = v.flat().map((p) => p[1]);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 0.06;
}

const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
const near = (n: number) => Math.round(n * 1e4) / 1e4;
export const point = (x: number, y: number, pressure: number, ms: number): Point => [near(clamp(x)), near(clamp(y)), near(clamp(pressure || 0.5)), Math.max(0, Math.round(ms))];

const isPoint = (p: unknown): p is Point => Array.isArray(p) && p.length === 4 && p.every((n) => typeof n === 'number' && Number.isFinite(n)) && p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1;
const isVariant = (v: unknown): v is Variant => Array.isArray(v) && v.length > 0 && v.every((s) => Array.isArray(s) && s.length > 0 && s.every(isPoint));

/** What was read from the tablet. Damaged samples are left out and named, so you can write them again. */
export function checked(rows: unknown[]): { samples: Samples; broken: string[] } {
  const samples: Samples = {};
  const broken: string[] = [];
  for (const row of rows) {
    const { char, variants } = (row ?? {}) as { char?: unknown; variants?: unknown };
    if (typeof char !== 'string' || !ALL.includes(char)) continue;
    const good = Array.isArray(variants) ? variants.filter(isVariant).slice(0, MOST) : [];
    if (good.length) samples[char] = good;
    if (!Array.isArray(variants) || good.length < Math.min(variants.length, MOST)) broken.push(char);
  }
  return { samples, broken };
}
