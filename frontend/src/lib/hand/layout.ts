/** Writes a text with your samples: which variant, how big, where, in lines and pages. All sizes are millimetres on A4. */
import { ink, outline, type InkPoint, type Path } from './ink';
import { ALL, LINES, type Samples, type Variant } from './model';

export type Paper = 'blank' | 'lined' | 'squared';
export type Look = {
  paper: Paper;
  size: number; // height of the writing field
  pen: number;
  lively: number; // 0 to 1
  cursive: boolean;
  seed: number;
  words: number; // space between words, 1 is normal
  letters: number; // space between letters, 1 is normal
  slant: number; // tangent, added to yours: positive leans to the right
  lines: number; // distance of the lines, 1 is normal
};

export const PAGE = { w: 210, h: 297 };
const LEFT = 20;
const RIGHT = 196;
/** Distance of the printed lines, and where the first one is. */
export const RULE = { lined: { step: 9, first: 18 }, squared: { step: 5, first: 1 } };

// ---------------------------------------------------------------- characters
const BANDS = 26;
const band = (y: number) => Math.min(BANDS - 1, Math.max(0, Math.floor((y + 0.66) / 0.04)));

/** A written character, ready to be set: x from its left edge, y from the baseline, in field units. */
export type Shape = { strokes: InkPoint[][]; w: number; left: number[]; right: number[] };

function shape(strokes: InkPoint[][]): Shape {
  const x0 = Math.min(...strokes.map((s) => Math.min(...s.map((p) => p.x))));
  const left = Array<number>(BANDS).fill(Infinity);
  const right = Array<number>(BANDS).fill(-Infinity);
  let w = 0;
  const moved = strokes.map((s) =>
    s.map((p) => {
      const x = p.x - x0;
      const b = band(p.y);
      w = Math.max(w, x);
      left[b] = Math.min(left[b], x);
      right[b] = Math.max(right[b], x);
      return { ...p, x };
    }),
  );
  return { strokes: moved, w, left, right };
}

/** Stands on the baseline even if you wrote it a little too high or low. What hangs or floats stays where you put it. */
function settled(c: string, v: Variant): Shape {
  const strokes = v.map(ink).map((s) => s.map((p) => ({ ...p, y: p.y - LINES.base })));
  const low = Math.max(...strokes.map((s) => Math.max(...s.map((p) => p.y))));
  const up = /[\p{L}\d.:!?%&€]/u.test(c) && !/[gjpqyQ]/.test(c) ? Math.min(0.05, Math.max(-0.05, low * 0.6)) : 0;
  return shape(strokes.map((s) => s.map((p) => ({ ...p, y: p.y - up }))));
}

const change = (s: Shape, f: (p: InkPoint) => InkPoint) => shape(s.strokes.map((line) => line.map(f)));
const scale = (s: Shape, n: number) => change(s, (p) => ({ ...p, x: p.x * n, y: p.y * n }));
const lift = (s: Shape, by: number) => change(s, (p) => ({ ...p, y: p.y - by }));
const top = (s: Shape) => Math.min(...s.strokes.map((line) => Math.min(...line.map((p) => p.y))));
const beside = (a: Shape, b: Shape, gap: number) => shape([...a.strokes, ...b.strokes.map((line) => line.map((p) => ({ ...p, x: p.x + a.w + gap })))]);

const SAME = 'cosuvwxz'; // these capitals look like the small letter, only bigger
const BIGGER = (LINES.base - LINES.top) / (LINES.base - LINES.mid);
export const DASH = '–'; // made from your hyphen

/** Signs of a calculation that you never wrote: small and high (or low) from your own digits, the rest drawn from lines. */
const RAISED: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-', '⁽': '(', '⁾': ')', 'ⁿ': 'n' };
const LOWERED: Record<string, string> = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9' };
/** What you have to write for it. */
const origin = (c: string) => RAISED[c] ?? LOWERED[c] ?? (c === '·' ? '.' : c);
type XY = [x: number, y: number];
const arc = (n: number, f: (t: number) => XY): XY[] => Array.from({ length: n + 1 }, (_, i) => f((i / n) * 2 * Math.PI));
const wave = (y: number): XY[] => arc(8, (t) => [0.2 * (t / 6.283), y - 0.025 * Math.sin(t)]);
const SIGNS: Record<string, XY[][]> = {
  '×': [[[0, -0.22], [0.15, -0.06]], [[0.15, -0.22], [0, -0.06]]],
  '<': [[[0.18, -0.27], [0, -0.15], [0.18, -0.03]]],
  '>': [[[0, -0.27], [0.18, -0.15], [0, -0.03]]],
  '≤': [[[0.18, -0.32], [0, -0.21], [0.18, -0.1]], [[0, -0.02], [0.18, -0.02]]],
  '≥': [[[0, -0.32], [0.18, -0.21], [0, -0.1]], [[0, -0.02], [0.18, -0.02]]],
  '≠': [[[0, -0.19], [0.2, -0.19]], [[0, -0.1], [0.2, -0.1]], [[0.15, -0.29], [0.05, 0]]],
  '≈': [wave(-0.19), wave(-0.1)],
  '±': [[[0.09, -0.29], [0.09, -0.09]], [[0, -0.19], [0.18, -0.19]], [[0, -0.02], [0.18, -0.02]]],
  '→': [[[0, -0.15], [0.32, -0.15]], [[0.22, -0.22], [0.32, -0.15], [0.22, -0.08]]],
  '⇒': [[[0, -0.18], [0.27, -0.18]], [[0, -0.1], [0.27, -0.1]], [[0.2, -0.25], [0.33, -0.14], [0.2, -0.03]]],
  '√': [[[0, -0.16], [0.04, -0.2], [0.1, 0], [0.2, -0.46], [0.34, -0.46]]],
  '°': [arc(12, (t) => [0.04 + 0.04 * Math.cos(t), -0.42 + 0.04 * Math.sin(t)])],
  'π': [[[0, -0.27], [0.25, -0.27]], [[0.08, -0.27], [0.05, 0]], [[0.17, -0.27], [0.17, -0.04], [0.21, 0]]],
  '∞': [arc(24, (t) => [0.15 + (0.15 * Math.cos(t)) / (1 + Math.sin(t) ** 2), -0.14 + (0.2 * Math.sin(t) * Math.cos(t)) / (1 + Math.sin(t) ** 2)])],
  '^': [[[0, -0.36], [0.06, -0.46], [0.12, -0.36]]],
};
/** Points close enough together to be bent like ink. */
const drawn = (lines: XY[][]): Shape =>
  shape(lines.map((l) => l.flatMap(([x, y], i) => {
    const [a, b] = l[i - 1] ?? [x, y];
    const n = i ? Math.max(1, Math.round(Math.hypot(x - a, y - b) / 0.02)) : 1;
    return Array.from({ length: n }, (_, j) => ({ x: a + ((x - a) * (j + 1)) / n, y: b + ((y - b) * (j + 1)) / n, k: 0.9 }));
  })));

export type Entry = { shapes: Shape[]; as?: string }; // as: what stands in for a character you haven't written
export type Font = { get(c: string): Entry | null; space: number };

export function makeFont(samples: Samples): Font {
  const known = new Map<string, Entry | null>();
  const own = (c: string): Entry | null => (samples[c]?.length ? { shapes: samples[c].map((v) => settled(c, v)) } : null);
  const from = (c: string, as: string, f: (s: Shape) => Shape): Entry | null => {
    const e = get(c);
    return e && { shapes: e.shapes.map(f), as: as || e.as };
  };
  const dots = (c: string, as: string, gap: number): Entry | null => {
    const dot = get('.');
    return dot && from(c, as, (s) => {
      const pair = beside(dot.shapes[0], dot.shapes[1 % dot.shapes.length], gap);
      return shape([...s.strokes, ...pair.strokes.map((line) => line.map((p) => ({ ...p, x: p.x + (s.w - pair.w) / 2, y: p.y + top(s) - 0.07 })))]);
    });
  };
  const make = (c: string): Entry | null => {
    const small = c.toLowerCase();
    if (RAISED[c]) return from(RAISED[c], '', (s) => lift(scale(s, 0.6), 0.24));
    if (LOWERED[c]) return from(LOWERED[c], '', (s) => lift(scale(s, 0.6), -0.08));
    if (c === '·') return from('.', '', (s) => lift(s, 0.14));
    if (SIGNS[c]) return { shapes: [drawn(SIGNS[c])] };
    if (c === DASH) return from('-', '', (s) => change(s, (p) => ({ ...p, x: p.x * (s.w < 0.16 ? 2 : 1.5) })));
    if (c === '-') return { shapes: [shape([Array.from({ length: 9 }, (_, i) => ({ x: i * 0.018, y: -0.13 - Math.sin(i / 3) * 0.004, k: 0.9 }))])], as: 'einen geraden Strich' };
    if (c === 'ß') return from('s', 'ss', (s) => beside(s, s, 0.09));
    if (c === '“') return own('„') && from('„', '„ weiter oben', (s) => lift(s, 0.4));
    if (c === '„') return own('“') && from('“', '“ weiter unten', (s) => lift(s, -0.4));
    if (c === "'") return from(',', 'ein Komma weiter oben', (s) => lift(s, 0.4));
    if (c === ':') return from('.', 'zwei Punkte', (s) => shape([...s.strokes, ...lift(s, 0.2).strokes]));
    if (c === ';') return get('.') && from(',', 'Punkt und Komma', (s) => shape([...s.strokes, ...lift(get('.')!.shapes[0], 0.2).strokes]));
    const base = c.normalize('NFD')[0];
    const under = (base !== c && get(base)?.as) || base; // what stands there: it can be a stand-in itself
    if (/[äöüÄÖÜ]/.test(c)) return dots(base, `${under} mit Punkten`, 0.09) ?? from(base, under, (s) => s);
    if (/[A-Z]/.test(c) && SAME.includes(small)) return own(small) && from(small, small, (s) => scale(s, BIGGER));
    if (/[A-Z]/.test(c)) return own(small) && from(small, small, (s) => s);
    if (/[a-z]/.test(c) && SAME.includes(c)) return own(c.toUpperCase()) && from(c.toUpperCase(), c.toUpperCase(), (s) => scale(s, 1 / BIGGER));
    return base !== c && ALL.includes(base) ? from(base, under, (s) => s) : null; // é is written e
  };
  const get = (c: string): Entry | null => {
    if (!known.has(c)) known.set(c, own(c) ?? make(c));
    return known.get(c)!;
  };
  const widths = [...'abcdeghknopqsuvxyz'].flatMap((c) => own(c)?.shapes.map((s) => s.w) ?? []);
  const usual = widths.length ? widths.reduce((a, b) => a + b, 0) / widths.length : 0.22;
  return { get, space: Math.min(0.54, Math.max(0.27, usual * 1.2 + 0.1)) };
}

// ---------------------------------------------------------------- chance
/** Always the same numbers for the same seed (mulberry32). */
export function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A slow drift between -1 and 1, the way a hand gets bigger and smaller over a line. */
const drift = (roll: () => number, long: number) => {
  const [a, b, c] = [roll() * 6.28, roll() * 6.28, long * (0.8 + roll() * 0.4)];
  return (at: number) => 0.65 * Math.sin(a + (6.28 * at) / c) + 0.35 * Math.sin(b + (6.28 * at) / (c * 0.37));
};

// ---------------------------------------------------------------- setting the text
export type Placed = {
  char: string;
  shape: Shape;
  variant: number;
  x: number; // left edge on the page
  y: number; // its baseline
  size: number;
  slant: number; // tangent
  press: number; // how strong the ink is, 1 is usual
  after?: Placed; // cursive: joined to this one
};
export type Gap = { char: string; x: number; y: number; w: number };
export type Page = { glyphs: Placed[]; gaps: Gap[]; lines: number[] }; // lines: the baselines that are used
export type Written = {
  pages: Page[];
  missing: string[]; // not written yet, and nothing stands in: a gap in the text
  replaced: [char: string, as: string][];
  unknown: string[]; // can't be written at all, an emoji for one: a gap too
};

/** One kind of quotes, dashes and spaces, whatever the keyboard or an AI made of them. */
export const plain = (text: string) =>
  text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u200b\u00ad\ufeff\u2060]/g, '')
    .replace(/[\t\u00a0\u2000-\u200a\u202f\u3000]/g, ' ')
    .replace(/(^|[\s(])["“”]/g, '$1„')
    .replace(/["”«]/g, '“')
    .replace(/»/g, '„')
    .replace(/[’‘‚´`]/g, "'")
    .replace(/[‐‑−]/g, '-')
    .replace(/[—―]/g, DASH)
    .replace(/…/g, '...');

/** What you see as one character: an emoji can be many. */
export function signs(word: string): string[] {
  const S = (Intl as unknown as { Segmenter?: new (l: string, o: object) => { segment(t: string): Iterable<{ segment: string }> } }).Segmenter;
  return S ? Array.from(new S('de', { granularity: 'grapheme' }).segment(word), (s) => s.segment) : Array.from(word);
}

/** How far the lines of writing are apart: on ruled paper always whole lines, and never closer than the writing needs. */
export function pitch(paper: Paper, size: number, lines = 1): number {
  if (paper === 'blank') return size * 0.92 * lines;
  const { step } = RULE[paper];
  const least = Math.ceil((size * (paper === 'lined' ? 0.68 : 0.8)) / step - 1e-9);
  return step * (least + (lines > 1 ? Math.max(1, Math.round(least * (lines - 1))) : 0));
}
/** The baselines of a page, top to bottom. */
export function baselines(paper: Paper, size: number, lines = 1): number[] {
  const step = pitch(paper, size, lines);
  const usual = pitch(paper, size); // the first line stays where it is
  let y = paper === 'blank' ? 18 + size * 0.6 : paper === 'lined' ? RULE.lined.first + usual : RULE.squared.first + 15 + usual;
  const out: number[] = [];
  for (; y <= PAGE.h - 12; y += step) out.push(y);
  return out;
}

const LETTER = /\p{L}/u;
/** A German word is best broken before a consonant and its vowel: "kapi-täns". Looks a few letters back for such a place. */
export function syllable(word: string, cut: number): number {
  for (let i = cut; i > 2 && i > cut - 5; i--) if (/^[^aeiouäöüy\P{L}][aeiouäöü]/iu.test(word.slice(i)) && !/(ch|ck|ph|th|qu)$/i.test(word.slice(0, i + 1))) return i;
  return cut;
}
const isSmall = (c: string) => /^[a-zäöüß]$/.test(c);

export function write(text: string, font: Font, look: Look): Written {
  const { size, pen, paper } = look;
  const much = look.lively * 2; // 1 is what looks like a calm hand
  const roll = dice(look.seed);
  const noise = () => roll() + roll() - 1;
  const [bigger, leaning, looser] = [drift(roll, 70), drift(roll, 95), drift(roll, 40)];
  const bases = baselines(paper, size, look.lines);
  const pages: Page[] = [{ glyphs: [], gaps: [], lines: [] }];
  const missing = new Set<string>();
  const replaced = new Map<string, string>();
  const unknown = new Set<string>();
  type Used = { last?: number; used: number[] }; // which variants of a character are on the paper already
  const history = new Map<string, Used>();
  let here: Placed[] = []; // the line being written
  let above: Placed[] = []; // and the one before it
  let n = 0; // characters so far: where the hand is in its drift
  let row = -1;
  let wave = drift(roll, 120);
  let slope = 0;

  const newLine = () => {
    [above, here] = [here, []];
    if (++row >= bases.length) {
      row = 0;
      above = [];
      pages.push({ glyphs: [], gaps: [], lines: [] });
    }
    wave = drift(roll, 120);
    slope = noise() * (paper === 'blank' ? 0.006 : 0.0008) * much;
    pages[pages.length - 1].lines.push(bases[row]);
  };

  type Word = { glyphs: (Placed | Gap)[]; w: number };
  const isGap = (g: Placed | Gap): g is Gap => !('shape' in g);
  const ends = (g: Placed | Gap) => g.x + (isGap(g) ? g.w : g.shape.w * g.size);

  /** The space between two letters. However close you want them, the ink never touches. */
  const room = (loose: number) => Math.max(pen * 1.3 + size * 0.015, pen + size * (0.075 * loose + 0.12 * (look.letters - 1)));

  /** This one time: a little wider or taller, turned or wavy. Too little to notice, but no two letters are alike. */
  const warp = (s: Shape): Shape => {
    if (!much) return s;
    const [sx, sy] = [1 + much * 0.035 * noise(), 1 + much * 0.035 * noise()];
    const [turn, lean, wave, a, b] = [much * 0.015 * noise(), much * 0.018 * noise(), much * 0.008, roll() * 6.28, roll() * 6.28];
    return change(s, (p) => {
      const x = p.x * sx + wave * (Math.sin(9 * p.y + a) - Math.sin(a));
      const y = p.y * sy + wave * Math.sin(8 * p.x + b);
      return { x: x - y * lean, y: y + (x - s.w / 2) * turn, k: p.k };
    });
  };

  /** A word on its own, from x = 0. `at`: where it will probably stand, to look at what is above. */
  const set = (chars: string[], at: number): Word => {
    const glyphs: Word['glyphs'] = [];
    let before: Placed | Gap | undefined;
    const now = new Map<string, Used & { word: Set<number> }>(); // counts only once the word is on the paper
    // the whole word sits, leans and is sized a little differently
    const word = {
      y: size * much * (paper === 'blank' ? 0.014 : 0.003) * noise(),
      size: 1 + much * 0.018 * noise(),
      slant: much * 0.016 * noise(),
    };
    for (const char of chars) {
      n++;
      const entry = font.get(char);
      const loose = 1 + much * (0.13 * looser(n) + 0.09 * noise());
      const from = before ? ends(before) + room(loose) : 0;
      if (!entry) {
        const need = origin(char);
        (ALL.includes(need) ? missing : unknown).add(need);
        const gap: Gap = { char, x: from, y: 0, w: size * (char === char.toLowerCase() ? 0.28 : 0.38) };
        glyphs.push(gap);
        before = gap;
        continue;
      }
      if (entry.as) replaced.set(char === DASH ? '-' : char, entry.as);
      let mine = now.get(char);
      if (!mine) {
        const h = history.get(char);
        now.set(char, (mine = { last: h?.last, used: [...(h?.used ?? [])], word: new Set() }));
      }
      const over = new Set(above.filter((g) => g.char === char && Math.abs(g.x - at - from) < size * 0.3).map((g) => g.variant));
      const variant = other(entry.shapes.length, mine.last, roll, mine.used, mine.word, over);
      mine.last = variant;
      mine.used[variant] = (mine.used[variant] ?? 0) + 1;
      mine.word.add(variant);
      const shape = warp(entry.shapes[variant]);
      const glyph: Placed = {
        char,
        shape,
        variant,
        x: 0,
        y: word.y + size * much * 0.007 * noise(),
        size: size * word.size * (1 + much * (0.022 * bigger(n) + 0.008 * noise())),
        slant: look.slant + word.slant + much * 0.032 * leaning(n),
        press: 1 + much * (0.05 * wave(n * 9) + 0.02 * noise()),
      };
      if (before) {
        glyph.x = from - (isGap(before) ? 0 : Math.min(closer(before.shape, shape), /[.,:;]/.test(before.char + char) ? 0.04 : 1) * size);
        if (look.cursive && !isGap(before) && isSmall(before.char) && isSmall(char) && joins(before.shape, shape)) {
          glyph.after = before;
          glyph.x += size * 0.05; // room for the line between them
        }
      }
      glyphs.push(glyph);
      before = glyph;
    }
    return { glyphs, w: before ? ends(before) : 0 };
  };

  const put = (glyphs: Word['glyphs'], x: number) => {
    const page = pages[pages.length - 1];
    for (const g of glyphs) {
      g.x += x;
      g.y += bases[row] + size * much * (paper === 'blank' ? 0.03 : 0.01) * wave(g.x) + slope * (g.x - LEFT);
      if (isGap(g)) page.gaps.push(g);
      else {
        page.glyphs.push(g);
        here.push(g);
        const h = history.get(g.char) ?? { used: [] };
        h.last = g.variant;
        h.used[g.variant] = (h.used[g.variant] ?? 0) + 1;
        history.set(g.char, h);
      }
    }
  };

  for (const paragraph of plain(text).replace(/\s+$/, '').split('\n')) {
    newLine();
    const [, before, mark, rest] = /^( *)(?:([-•*·–]|\d{1,3}[.)]) +(?=\S))?(.*)$/.exec(paragraph)!;
    // always clearly more than between two letters
    const space = () => Math.max(room(1) * 1.6, size * font.space * look.words * (1 + much * (0.07 * looser(n) + 0.09 * noise())));
    const edge = () => LEFT + much * 0.5 * noise() + Math.min(8, before.length) * size * 0.14;
    let from = LEFT;
    let x = edge();
    let start = true; // nothing on this line yet
    let indent = Math.min(8, before.length) * size * 0.14;
    if (mark) {
      const bullet = set(signs(/\d/.test(mark) ? mark : '-'), x);
      put(bullet.glyphs, x);
      indent += Math.max(size * (/\d/.test(mark) ? 0.8 : 0.55), bullet.w + size * font.space); // the lines below start under the text, not under the dash
      from = LEFT + indent;
      x = from + much * 0.3 * noise();
    }
    from = LEFT + indent;
    const next = () => {
      newLine();
      x = from + much * 0.5 * noise();
      start = true;
    };
    for (const piece of rest.match(/ +|[^ ]+/g) ?? []) {
      if (piece[0] === ' ') {
        if (!start) for (let i = 0; i < Math.min(8, piece.length); i++) x += space();
        continue;
      }
      // "Donau-Dampfer" may end a line after its hyphen
      for (const [i, part] of (piece.match(/.+?\p{L}-(?=\p{L})|.+/gu) ?? []).entries()) {
        const chars = signs(part);
        if (i) x += room(1);
        const count = n;
        let word = set(chars, x);
        if (!start && x + word.w > RIGHT) {
          next();
          n = count;
          word = set(chars, x); // again: something else is above it now
        }
        let { glyphs } = word;
        // longer than a whole line: break it with a hyphen
        while (glyphs.length > 3 && x + ends(glyphs[glyphs.length - 1]) > RIGHT) {
          const dash = set(['-'], x);
          let cut = glyphs.findIndex((g) => x + ends(g) + room(1) + dash.w > RIGHT);
          cut = Math.min(glyphs.length - 2, Math.max(2, cut));
          cut = syllable(glyphs.map((g) => g.char).join(''), cut);
          const head = glyphs.slice(0, cut);
          if (LETTER.test(glyphs[cut - 1].char) && LETTER.test(glyphs[cut].char)) {
            for (const g of dash.glyphs) g.x += ends(head[cut - 1]) + room(1);
            head.push(...dash.glyphs);
          }
          put(head, x);
          glyphs = glyphs.slice(cut);
          const off = glyphs[0].x;
          for (const g of glyphs) g.x -= off;
          if (!isGap(glyphs[0])) glyphs[0].after = undefined;
          next();
        }
        const w = ends(glyphs[glyphs.length - 1]);
        put(glyphs, x);
        x += w;
        start = false;
      }
    }
  }
  return { pages, missing: [...missing], replaced: [...replaced], unknown: [...unknown] };
}

/**
 * Which variant comes next. Never the same twice in a row; if possible none that is in this word already or right above;
 * of the rest the one used least, so all of them take turns.
 */
export function other(count: number, last: number | undefined, roll: () => number, used: number[] = [], word?: Set<number>, above?: Set<number>): number {
  const all = Array.from({ length: count }, (_, i) => i);
  const least = Math.min(...all.map((i) => used[i] ?? 0));
  const cost = all.map((i) => (i === last ? 1000 : 0) + (word?.has(i) ? 100 : 0) + (above?.has(i) ? 10 : 0) + (used[i] ?? 0) - least);
  const cheapest = Math.min(...cost);
  const best = all.filter((i) => cost[i] === cheapest);
  return best[Math.floor(roll() * best.length)];
}

/** How much two characters may move together, the o under the T, before they would touch. */
export function closer(a: Shape, b: Shape): number {
  let room = 0.13;
  for (let i = 0; i < BANDS; i++)
    for (let j = Math.max(0, i - 1); j <= Math.min(BANDS - 1, i + 1); j++) room = Math.min(room, a.w - a.right[i] + b.left[j]);
  return room;
}

// ---------------------------------------------------------------- cursive (an experiment)
const HIGH = LINES.mid - LINES.base - 0.05;
const near = (p: InkPoint) => p.y > HIGH && p.y < 0.06;
/** The stroke the pen would go on from: not the dot of the i. */
const body = (s: Shape) => [...s.strokes].reverse().find((line) => Math.max(...line.map((p) => p.y)) > HIGH) ?? s.strokes[0];
/** Only where a line is natural: from the right side of one to the left side of the next, neither far up nor down. */
export function joins(a: Shape, b: Shape): boolean {
  const end = body(a).slice(-1)[0];
  const start = b.strokes[0][0];
  return near(end) && near(start) && end.x >= a.w * 0.6 && start.x <= b.w * 0.5;
}

// ---------------------------------------------------------------- onto the page
function onPage(g: Placed, p: InkPoint): InkPoint {
  const y = p.y * g.size;
  return { x: g.x + p.x * g.size - y * g.slant, y: g.y + y, k: p.k * g.press };
}

/** The ink of one character, as shapes to fill. */
export function shapesOf(g: Placed, pen: number): Path[] {
  const lines = g.shape.strokes.map((s) => s.map((p) => onPage(g, p)));
  if (g.after) {
    const from = body(g.after.shape).slice(-1)[0];
    const [a, b] = [onPage(g.after, from), lines[0][0]];
    const dx = Math.max(0.2, b.x - a.x);
    const k = Math.min(a.k, b.k, 0.85);
    lines.push(
      Array.from({ length: 15 }, (_, i) => {
        const t = i / 14;
        const mix = (p: number, q: number, r: number, s: number) => (1 - t) ** 3 * p + 3 * (1 - t) ** 2 * t * q + 3 * (1 - t) * t * t * r + t ** 3 * s;
        const dip = Math.min(0.03 * g.size, dx * 0.2);
        return { x: mix(a.x, a.x + dx * 0.45, b.x - dx * 0.4, b.x), y: mix(a.y, a.y + dip, b.y + dip, b.y), k };
      }),
    );
  }
  return lines.flatMap((l) => outline(l, pen, 0.008));
}
