import { describe, expect, it } from 'vitest';
import { ink, outline, thin } from './ink';
import { baselines, closer, DASH, dice, makeFont, other, PAGE, pitch, plain, RULE, shapesOf, signs, syllable, write, type Look, type Placed } from './layout';
import { ALL, checked, LINES, MOST, nameOf, point, tooSmall, WANTED, type Samples, type Stroke, type Variant } from './model';
import { commands, rules } from './page';
import { pdf } from './pdf';

const line = (...pts: [number, number][]): Stroke => pts.map(([x, y], i) => [x, y, 0.4, i * 12]);
/** A stick for every character: a different width for each variant, standing on the baseline. */
const stick = (n: number, high = 0.28): Variant => [line([0.4, LINES.base - high], [0.4, LINES.base - high / 2], [0.4, LINES.base], [0.5, LINES.base], [0.55 + n * 0.01, LINES.base])];
const all = (chars = ALL, times = 3): Samples => Object.fromEntries(chars.map((c) => [c, Array.from({ length: times }, (_, n) => stick(n))]));
const LOOK: Look = { paper: 'lined', size: 10, pen: 0.5, lively: 0.5, cursive: false, seed: 1, words: 1, letters: 1, slant: 0, lines: 1 };
const go = (text: string, look: Partial<Look> = {}, samples = all()) => write(text, makeFont(samples), { ...LOOK, ...look });
/** The text as it stands on the page, line by line. */
const read = (out: ReturnType<typeof go>, size = LOOK.size) =>
  out.pages.map((p) => p.lines.map((y) => p.glyphs.filter((g) => Math.abs(g.y - y) < size * 0.2).map((g) => g.char).join('')));
const right = (g: Placed) => g.x + g.shape.w * g.size;

describe('samples', () => {
  it('keeps what is good and names what is damaged', () => {
    const good = stick(0);
    const { samples, broken } = checked([
      { char: 'a', variants: [good, [[[0.1, NaN, 0.5, 0]]]] },
      { char: 'b', variants: 'x' },
      { char: 'c', variants: Array(MOST + 1).fill(good) },
      { char: 'd', variants: [[]] },
      { char: 'e', variants: [[[[0.1, 7, 0.5, 0]]]] },
      { char: '__proto__', variants: [good] },
      null, 7, {},
    ]);
    expect(samples).toEqual({ a: [good], c: Array(MOST).fill(good) });
    expect(broken).toEqual(['a', 'b', 'd', 'e']);
  });
  it('wants five, and keeps the three you wrote before', () => {
    expect([WANTED, MOST]).toEqual([5, 8]);
    const three = [stick(0), stick(1), stick(2)];
    expect(checked([{ char: 'a', variants: three }])).toEqual({ samples: { a: three }, broken: [] });
  });
  it('keeps points inside the field', () => {
    expect(point(-1, 2, 0, -5)).toEqual([0, 1, 0.5, 0]);
    expect(point(0.123456, 0.5, 0.33333, 12.6)).toEqual([0.1235, 0.5, 0.3333, 13]);
  });
  it('knows a slip of the pen from a letter', () => {
    const dot: Variant = [line([0.5, 0.6], [0.51, 0.6])];
    expect(tooSmall('a', dot)).toBe(true);
    expect(tooSmall('.', dot)).toBe(false);
    expect(tooSmall('a', stick(0))).toBe(false);
  });
  it('has every character once, with a name', () => {
    expect(new Set(ALL).size).toBe(ALL.length);
    expect([...'azAZäöüÄÖÜß09.,;:!?-()„“\'/+=%€&@'].every((c) => ALL.includes(c))).toBe(true);
    expect([nameOf('l'), nameOf('I'), nameOf('0'), nameOf('„')]).toEqual(['Kleines l', 'Großes I', 'Zahl 0', 'Anführungszeichen unten']);
  });
});

describe('ink', () => {
  it('is wider where the pen pressed', () => {
    const at = (p: number) => ink(Array.from({ length: 20 }, (_, i) => [0.2 + i * 0.02, 0.5, p, i * 8]))[10].k;
    expect(at(0.8)).toBeGreaterThan(at(0.2) * 1.2);
  });
  it('is thinner where the pen was fast', () => {
    const at = (ms: number) => ink(Array.from({ length: 20 }, (_, i) => [0.2 + i * 0.02, 0.5, 0.5, i * ms]))[10].k;
    expect(at(3)).toBeLessThan(at(30));
  });
  it('turns every outline the same way, or overlaps would become holes', () => {
    const loop = Array.from({ length: 60 }, (_, i) => ({ x: 5 + 0.1 * Math.cos(i / 5), y: 5 + 0.1 * Math.sin(i / 5), k: 1 }));
    const back = [...loop].reverse();
    const area = (p: number[]) => p.reduce((s, _, i) => (i % 2 ? s : s + p[i] * p[(i + 3) % p.length] - p[(i + 2) % p.length] * p[i + 1]), 0);
    for (const pts of [loop, back]) {
      const discs = outline(pts, 0.5).filter((p) => p.length === 32);
      expect(discs.length).toBeGreaterThan(20); // tighter than the pen is wide: filled, not a ring
      expect(discs.every((p) => area(p) < 0)).toBe(true);
    }
    const straight = outline([{ x: 0, y: 0, k: 1 }, { x: 5, y: 1, k: 1 }, { x: 9, y: 0, k: 1 }], 0.5);
    expect(straight.every((p) => area(p) < 0)).toBe(true);
  });
  it('copes with a tap, a repeated point and no points', () => {
    expect(ink([])).toEqual([]);
    expect(outline([], 1)).toEqual([]);
    expect(ink([[0.5, 0.5, 0.5, 0], [0.5, 0.5, 0.5, 9]])).toHaveLength(1);
    expect(outline(ink(line([0.5, 0.5])), 1)).toHaveLength(1);
    expect(outline(ink(line([0.1, 0.1], [0.4, 0.4], [0.1, 0.1])), 1).flat().every(Number.isFinite)).toBe(true); // straight back
  });
  it('leaves out points on a straight line only', () => {
    expect(thin([0, 0, 1, 0.001, 2, 0, 2, 2], 0.01)).toEqual([0, 0, 2, 0, 2, 2]);
  });
});

describe('writing', () => {
  const TEXT = 'Liebe Oma, vielen Dank für das schöne Geschenk! Über den Pullover habe ich mich sehr gefreut, er passt genau und ist sehr warm.';

  it('comes out the same for the same seed, and different for another', () => {
    expect(go(TEXT)).toEqual(go(TEXT));
    expect(go(TEXT, { seed: 2 })).not.toEqual(go(TEXT));
    const roll = dice(3);
    expect([roll(), roll()]).not.toEqual([roll(), roll()]);
  });
  it('never takes the same variant twice in a row', () => {
    const glyphs = go('e'.repeat(300) + ' ' + 'anna otto '.repeat(30)).pages.flatMap((p) => p.glyphs);
    for (const c of 'eanto') {
      const used = glyphs.filter((g) => g.char === c).map((g) => g.variant);
      expect(used.some((v, i) => i > 0 && v === used[i - 1])).toBe(false);
      expect(new Set(used).size).toBe(3);
    }
    expect(other(1, 0, () => 0.9)).toBe(0);
  });
  it('breaks lines between words, stays on the paper and loses nothing', () => {
    const out = go(TEXT);
    const lines = read(out).flat();
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join('')).toBe(TEXT.replace(/ /g, ''));
    const words = TEXT.split(' ');
    for (let i = 0, l = 0; l < lines.length; l++) {
      let line = '';
      while (line.length < lines[l].length) line += words[i++];
      expect(line).toBe(lines[l]);
    }
    for (const g of out.pages[0].glyphs) expect(right(g)).toBeLessThan(PAGE.w - 10);
  });
  it('keeps empty lines and paragraphs', () => {
    expect(read(go('eins\n\nzwei\r\ndrei\n\n'))).toEqual([['eins', '', 'zwei', 'drei']]);
    expect(read(go(''))).toEqual([['']]);
  });
  it('hangs a list under its text', () => {
    const [page] = go(`- ${'Milch und Eier '.repeat(8)}\n- Brot\n12. Käse`).pages;
    const starts = page.lines.map((y) => page.glyphs.filter((g) => Math.abs(g.y - y) < 2).sort((a, b) => a.x - b.x));
    expect(starts[0][0].char).toBe('-');
    expect(starts[1][0].char).not.toBe('-');
    expect(Math.abs(starts[1][0].x - starts[0][1].x)).toBeLessThan(1);
    expect(starts[1][0].x - starts[0][0].x).toBeGreaterThan(3);
    expect(starts[starts.length - 1].map((g) => g.char).join('')).toBe('12.Käse');
  });
  it('breaks a word that is longer than the line with a hyphen, but not a number', () => {
    const word = 'Donaudampfschifffahrtsgesellschaftskapitänsmützenabzeichenfabrikdirektorin'.repeat(2);
    const lines = read(go(word)).flat();
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.slice(0, -1).every((l) => l.endsWith('-'))).toBe(true);
    expect(lines.join('').replace(/-/g, '')).toBe(word);
    const digits = read(go('1234567890'.repeat(12))).flat();
    expect(digits.join('')).toBe('1234567890'.repeat(12));
    for (const size of [7, 18]) for (const g of go(word, { size }).pages[0].glyphs) expect(right(g)).toBeLessThan(PAGE.w - 8);
    expect(syllable('kapitäns', 5)).toBe(4);
    expect(syllable('machen', 3)).toBe(3);
  });
  it('may break after the hyphen of a word', () => {
    const lines = read(go(`${'Haus '.repeat(8)}${'Donau-Dampfer-Fahrt-'.repeat(2)}Karte`)).flat();
    expect(lines[0].endsWith('-')).toBe(true);
    expect(lines.join('')).not.toContain('--');
  });
  it('goes on on the next page', () => {
    const out = go('Zeile\n'.repeat(70));
    expect(out.pages.length).toBe(3);
    expect(read(out).flat().filter((l) => l === 'Zeile')).toHaveLength(70);
  });
  it.each(['lined', 'squared'] as const)('stands on the lines of %s paper', (paper) => {
    const { step, first } = RULE[paper];
    const printed = rules(paper).filter(([, a, , b]) => a === b).map(([, y]) => y);
    for (const size of [7, 10, 13.5, 18]) {
      expect(pitch(paper, size) % step).toBeCloseTo(0);
      for (const y of baselines(paper, size)) expect(printed.some((p) => Math.abs(p - y) < 1e-6)).toBe(true);
      expect(baselines(paper, size)[0] - size * (LINES.base - LINES.top)).toBeGreaterThan(first); // tall letters don't leave the paper
      const page = go(TEXT, { paper, size }).pages[0];
      for (const g of page.glyphs) expect(Math.min(...page.lines.map((y) => Math.abs(g.y - y)))).toBeLessThan(size * 0.04);
    }
  });
  it('stands on the baseline even when it was written too high', () => {
    const high = Object.fromEntries([...'na'].map((c) => [c, [stick(0).map((s) => s.map((p) => [p[0], p[1] - 0.05, p[2], p[3]] as Stroke[number]))]]));
    const lowest = Math.max(...makeFont(high).get('n')!.shapes[0].strokes.flat().map((p) => p.y));
    expect(lowest).toBeGreaterThan(-0.025);
  });
  it('keeps characters apart', () => {
    for (const seed of [1, 2, 3]) {
      const line = go('nnnunununnnunun', { seed }).pages[0].glyphs;
      for (let i = 1; i < line.length; i++) {
        const a = shapesOf(line[i - 1], 0.5).flatMap((p) => p.filter((_, j) => !(j % 2)));
        const b = shapesOf(line[i], 0.5).flatMap((p) => p.filter((_, j) => !(j % 2)));
        expect(Math.min(...b)).toBeGreaterThan(Math.max(...a));
      }
    }
  });
  it('moves an o under a T, but not two sticks into each other', () => {
    const font = makeFont({ T: [[line([0.3, 0.24], [0.6, 0.24]), line([0.45, 0.24], [0.45, 0.68])]], l: [stick(0)], o: [[line([0.4, 0.45], [0.5, 0.45], [0.5, 0.66], [0.4, 0.66], [0.4, 0.45])]] });
    const s = (c: string) => font.get(c)!.shapes[0];
    expect(closer(s('T'), s('o'))).toBeGreaterThan(0.1);
    expect(closer(s('l'), s('l'))).toBeCloseTo(0, 2);
  });
  it('gets livelier only when you want it', () => {
    const spread = (lively: number) => {
      const s = go(TEXT, { lively }).pages[0].glyphs.map((g) => g.size);
      return Math.max(...s) - Math.min(...s);
    };
    expect(spread(0)).toBe(0);
    expect(spread(1)).toBeGreaterThan(spread(0.3));
  });
});

describe('spacing, slant and lines', () => {
  const gaps = (look: Partial<Look>) => {
    const g = go('nn nn', { lively: 0, ...look }).pages[0].glyphs;
    return { letter: g[1].x - right(g[0]), word: g[2].x - right(g[1]) };
  };

  it('keeps words clearly apart, and more or less as you like', () => {
    const { letter, word } = gaps({});
    expect(word).toBeGreaterThan(letter * 2.2);
    expect(gaps({ words: 0.6 }).word).toBeLessThan(word * 0.7);
    expect(gaps({ words: 1.4 }).word).toBeGreaterThan(word * 1.3);
    expect(gaps({ words: 0.6, letters: 1.6 }).word).toBeGreaterThan(gaps({ words: 0.6, letters: 1.6 }).letter * 1.5);
  });
  it('moves letters closer or further, but never into each other', () => {
    expect(gaps({ letters: 0.4 }).letter).toBeLessThan(gaps({}).letter);
    expect(gaps({ letters: 1.6 }).letter).toBeGreaterThan(gaps({}).letter);
    for (const size of [7, 18])
      for (const pen of [0.2, 1.2])
        for (const seed of [1, 2, 3]) {
          const line = go('nnnunununn', { seed, size, pen, letters: 0.4, lively: 1 }).pages[0].glyphs;
          const xs = (g: Placed) => shapesOf({ ...g, slant: 0 }, pen).flatMap((p) => p.filter((_, j) => !(j % 2)));
          for (let i = 1; i < line.length; i++) expect(Math.min(...xs(line[i]))).toBeGreaterThan(Math.max(...xs(line[i - 1])));
        }
  });
  it('leans the letters', () => {
    const lean = (slant: number) => {
      const [g] = go('l', { lively: 0, slant }).pages[0].glyphs;
      const pts = shapesOf(g, 0.5).flatMap((p) => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[i * 2 + 1]]));
      return pts.reduce((a, b) => (b[1] < a[1] ? b : a))[0] - g.x; // where the top is
    };
    expect(lean(0.3)).toBeGreaterThan(lean(0) + 0.6);
    expect(lean(-0.3)).toBeLessThan(lean(0) - 0.6);
  });
  it.each(['blank', 'lined', 'squared'] as const)('sets the lines of %s paper further apart', (paper) => {
    for (const size of [7, 10, 18]) {
      expect(pitch(paper, size, 1.4)).toBeGreaterThan(pitch(paper, size));
      if (paper === 'blank') expect(pitch(paper, size, 0.85)).toBeLessThan(pitch(paper, size));
      else {
        expect(pitch(paper, size, 0.85)).toBe(pitch(paper, size));
        expect(pitch(paper, size, 1.4) % RULE[paper].step).toBeCloseTo(0);
        const printed = rules(paper).map(([, y]) => y);
        for (const y of baselines(paper, size, 1.4)) expect(printed.some((p) => Math.abs(p - y) < 1e-6)).toBe(true);
      }
      expect(baselines(paper, size, 1.4)[0]).toBe(baselines(paper, size)[0]);
    }
  });
});

describe('variation', () => {
  const five = () => all(ALL, 5);
  const used = (text: string, c: string, look: Partial<Look> = {}) => go(text, look, five()).pages.flatMap((p) => p.glyphs).filter((g) => g.char === c);

  it('lets all variants take turns', () => {
    for (const seed of [1, 2, 3]) {
      const variants = used('e '.repeat(50), 'e', { seed }).map((g) => g.variant);
      for (let v = 0; v < 5; v++) expect(Math.abs(variants.filter((x) => x === v).length - 10)).toBeLessThanOrEqual(2);
    }
  });
  it('takes a different one for each time in a word', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const page = go('Ananas Banane '.repeat(10), { seed, paper: 'blank' }, five()).pages[0];
      let word: Placed[] = [];
      for (const [i, g] of page.glyphs.entries()) {
        word.push(g);
        const next = page.glyphs[i + 1];
        if (next && next.x - right(g) > 0 && next.x - right(g) < 2.5) continue;
        for (const c of 'an') {
          const variants = word.filter((w) => w.char === c).map((w) => w.variant);
          expect(new Set(variants).size).toBe(Math.min(5, variants.length));
        }
        word = [];
      }
    }
  });
  it('mostly avoids the one right above', () => {
    const page = go('e\n'.repeat(20), { lively: 0 }, five()).pages[0];
    for (let i = 1; i < page.glyphs.length; i++) expect(page.glyphs[i].variant).not.toBe(page.glyphs[i - 1].variant);
    expect(other(3, 0, () => 0, [1, 0, 5], new Set([1]), new Set())).toBe(2);
    expect(other(3, undefined, () => 0, [0, 0, 0], undefined, new Set([0, 1]))).toBe(2);
    expect(other(2, undefined, () => 0, [0, 0], new Set([0, 1]), new Set([0]))).toBe(1);
  });
  it('bends every letter a little, but only when lively', () => {
    const widths = (lively: number) => new Set(used('e e e e e e e e e e', 'e', { lively }).filter((g) => g.variant === 0).map((g) => g.shape.w));
    expect(widths(0).size).toBe(1);
    expect(widths(0.5).size).toBeGreaterThan(1);
    const w = [...widths(1)];
    expect(Math.max(...w) / Math.min(...w)).toBeLessThan(1.2); // the same hand
  });
});

describe('characters you have not written', () => {
  it('leaves a gap and says which', () => {
    const out = go('Quark 7 🙂 [x] 👩‍👩‍👧', {}, all([...'uarkx']));
    expect(out.missing).toEqual(['Q', '7']);
    expect(out.unknown).toEqual(['🙂', '[', ']', '👩‍👩‍👧']);
    expect(out.pages[0].gaps.map((g) => g.char).join('')).toBe('Q7🙂[]👩‍👩‍👧');
    expect(out.pages[0].gaps.every((g) => g.w > 2)).toBe(true);
  });
  it('says what stands in', () => {
    const out = go('Aß Ü é CX „a“ a–b', {}, all([...'abcsue.„']));
    expect(Object.fromEntries(out.replaced)).toMatchObject({ A: 'a', ß: 'ss', Ü: 'u mit Punkten', é: 'e', C: 'c', '“': '„ weiter oben', '-': 'einen geraden Strich' });
    expect(out.missing).toEqual(['X']);
  });
  it('never hangs on one, whatever is there', () => {
    for (const have of ['', 'a', '„', '“', '.', ',', 'A', 'x']) {
      const font = makeFont(all([...have]));
      for (const c of [...ALL, 'é', '🙂', DASH, '#']) expect(() => font.get(c)).not.toThrow();
    }
  });
  it('uses one kind of quotes, dashes and spaces', () => {
    expect(plain('"Ja", sagt ”er“.\u00a0So\u200b… — ‚x’ ("y")')).toBe('„Ja“, sagt „er“. So... – \'x\' („y“)');
    expect(signs('a🙂👩‍👩‍👧')).toEqual(['a', '🙂', '👩‍👩‍👧']);
    expect(plain('a\u0308')).toBe('ä');
  });
});

describe('cursive', () => {
  it('joins small letters only, and only when it is on', () => {
    const run: Samples = Object.fromEntries([...'nmN'].map((c) => [c, [[line([0.35, 0.42], [0.36, 0.68], [0.45, 0.45], [0.55, 0.5], [0.56, 0.67])]]]));
    const joined = (cursive: boolean) => go('nmn Nn', { cursive }, run).pages[0].glyphs.map((g) => !!g.after);
    expect(joined(true)).toEqual([false, true, true, false, false]);
    expect(joined(false)).toEqual([false, false, false, false, false]);
    const [a, b] = go('nm', { cursive: true }, run).pages[0].glyphs;
    expect(shapesOf(b, 0.5).length).toBeGreaterThan(shapesOf({ ...b, after: undefined }, 0.5).length);
    expect(shapesOf(b, 0.5).flat().every(Number.isFinite) && a.x < b.x).toBe(true);
  });
});

describe('pdf', () => {
  it('can end with photos, each with an entry in the index', async () => {
    const jpeg = Uint8Array.from([255, 216, 1, 2, 3, 255, 217]);
    const file = await pdf(3, (i) => (i ? { jpeg, w: 400, h: 300, margin: 10 } : ''));
    const text = Array.from(file, (b) => String.fromCharCode(b)).join('');
    const at = Number(/startxref\n(\d+)\n/.exec(text)![1]);
    const rows = [...text.slice(at).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(rows).toHaveLength(2 + 3 * 2 + 2);
    rows.forEach((pos, i) => expect(text.slice(pos).startsWith(`${i + 1} 0 obj\n`)).toBe(true));
    expect(text).toContain(`/Size ${rows.length + 1} `);
    expect(text.match(/\/XObject << \/P (\d+) 0 R >>/g)).toEqual(['/XObject << /P 9 0 R >>', '/XObject << /P 10 0 R >>']);
    expect(text.split('/Filter /DCTDecode /Length 7 >>')).toHaveLength(3);
  });
  it('has a page for each page, and an index that finds every object', async () => {
    const out = go('Hallo Welt\n'.repeat(40));
    const file = await pdf(out.pages.length, (i) => commands(out.pages[i], { paper: 'squared', color: '#1c3f94', pen: 0.5 }));
    const text = Array.from(file, (b) => String.fromCharCode(b)).join('');
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text.endsWith('%%EOF\n')).toBe(true);
    const at = Number(/startxref\n(\d+)\n/.exec(text)![1]);
    expect(text.slice(at, at + 5)).toBe('xref\n');
    const rows = [...text.slice(at).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(rows).toHaveLength(2 + out.pages.length * 2);
    rows.forEach((pos, i) => expect(text.slice(pos).startsWith(`${i + 1} 0 obj\n`)).toBe(true));
    expect(text).toContain(`/Size ${rows.length + 1} `);
    expect(text).toContain(`/Count ${out.pages.length} `);
    const [, length] = /\/Length (\d+) \/Filter \/FlateDecode/.exec(text)!;
    const from = text.indexOf('stream\n') + 7;
    expect(text.slice(from + Number(length)).startsWith('\nendstream')).toBe(true);
    const ops = await new Response(new Blob([file.slice(from, from + Number(length))]).stream().pipeThrough(new DecompressionStream('deflate'))).text();
    expect(ops).toMatch(/^2\.834646 0 0 -2\.834646 0 841\.89 cm\n/);
    expect(ops).toContain('0.110 0.247 0.580 rg');
    expect(ops.match(/^f$/gm)).toHaveLength(out.pages[0].glyphs.length);
    expect(ops).not.toMatch(/NaN|Infinity|undefined|e-/);
  });
});
