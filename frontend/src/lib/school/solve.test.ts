import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: async () => ({}) }));
import type { Ctx } from '../extras/types';
import { forHand, layOut, readSettings } from '../hand/pages';
import { makeFont } from '../hand/layout';
import { ALL, LINES, type Samples } from '../hand/model';
import { askNeeds, boardNote, clean, packs, pagesIn, solve } from './solve';

type Asked = { q: string; o: Parameters<Ctx['ai']>[1] };
const fake = (...replies: (string | [string])[]) => {
  const asked: Asked[] = [];
  const ai: Ctx['ai'] = async (q, o) => {
    asked.push({ q, o });
    const r = replies[asked.length - 1] ?? '';
    return typeof r === 'string' ? r : (o?.failed?.(r[0]), '');
  };
  return { ai, asked };
};
const H = { text: 'S. 42 Nr. 3', subject: 'Mathematik' };
const o = () => ({ signal: new AbortController().signal });
const photos = (n: number) => Array.from({ length: n }, (_, i) => `data:image/jpeg;base64,${i + 1}`);

it.each([
  ['S. 42 Nr. 3', 'Buch S. 42'], ['Seite 42 und 43, Aufgabe 1', 'Buch S. 42 und 43'], ['Buch S. 12 - 14 lesen', 'Buch S. 12-14'], ['Workbook p. 7', 'Workbook S. 7'], ['Lektüre S. 30, S. 35', 'Lektüre S. 30, S. 35'],
  ['Arbeitsblatt 2 fertig machen', 'Arbeitsblatt 2'], ['S. 5 und das AB', 'Buch S. 5, Arbeitsblatt'],
  ['Gedicht analysieren', ''], ['Vokabeln ab 3 Uhr lernen', ''], ['Berechne 3 · 4', ''], ['Maus 42 zeichnen', ''],
])('reads the pages in %s', (text, pages) => expect(pagesIn(text)).toBe(pages));

it('asks what it needs only when the homework does not say', async () => {
  const none = fake();
  expect(await askNeeds(none.ai, H)).toBe('Buch S. 42');
  expect(none.asked).toHaveLength(0);
  const say = async (reply: string) => askNeeds(fake(reply).ai, { text: 'Gedicht analysieren', subject: 'Deutsch' });
  expect(await say('das Gedicht.')).toBe('das Gedicht');
  expect(await say('NICHTS')).toBe('');
  expect(await say('')).toBeUndefined();
  expect(await say('Dafür brauche ich '.repeat(10))).toBeUndefined();
});

describe('solving', () => {
  it('sends up to five photos in one question', async () => {
    const { ai, asked } = fake('Nr. 3\nx = 2\nENDE');
    expect(await solve(ai, H, photos(5), o())).toEqual({ text: 'Nr. 3\nx = 2', why: '', missing: '', cut: false });
    expect(asked).toHaveLength(1);
    expect(asked[0].o).toMatchObject({ smart: true, image: photos(5) });
    expect(asked[0].q).toContain('5 Bilder');
  });
  it('has more than five copied first, in packs, and solves from the text', async () => {
    const { ai, asked } = fake('Nr. 3: Löse x + 1 = 3\nENDE', 'NICHTS\nENDE', 'Formel\nENDE', 'x = 2\nENDE');
    expect(await solve(ai, H, photos(12), o())).toMatchObject({ text: 'x = 2', cut: false });
    expect(asked.map((a) => a.o?.image?.length ?? 0)).toEqual([5, 5, 2, 0]);
    expect(asked[1].q).toContain('Seite 6 bis 10 von 12');
    expect(asked[3].q).toContain('Löse x + 1 = 3');
    expect(asked[3].q).toContain('Formel');
    expect(asked[3].q).not.toContain('NICHTS\n');
  });
  it('says which photos nobody could read, instead of solving without them', async () => {
    const { ai, asked } = fake('Text\nENDE', ['Google ist gerade überlastet.']);
    expect(await solve(ai, H, photos(7), o())).toMatchObject({ text: '', why: 'Die Fotos 6 bis 7 konnte ich nicht lesen. Google ist gerade überlastet.' });
    expect(asked).toHaveLength(2);
  });
  it('says why nothing came', async () => expect(await solve(fake(['Zum Ansehen von Bildern brauche ich einen Schlüssel.']).ai, H, photos(1), o())).toMatchObject({ text: '', why: 'Zum Ansehen von Bildern brauche ich einen Schlüssel.' }));
  it('keeps what is missing apart from the solution', async () => {
    expect(await solve(fake('Es fehlt: Buch S. 43\n\nNr. 3\nx = 2\nENDE').ai, H, [], o())).toMatchObject({ text: 'Nr. 3\nx = 2', missing: 'Buch S. 43' });
    expect(await solve(fake('Es fehlt: die Aufgabe\nENDE').ai, H, [], o())).toMatchObject({ text: '', missing: 'die Aufgabe' });
  });
  it('notices when it stops too early', async () => expect(await solve(fake('Nr. 3\nx =').ai, H, [], o())).toMatchObject({ text: 'Nr. 3\nx =', cut: true }));
  it('changes a solution as you wish', async () => {
    const { ai, asked } = fake('kurz\nENDE');
    await solve(ai, H, [], { ...o(), before: 'lange Lösung', wish: 'kürzer' });
    expect(asked[0].q).toContain('lange Lösung');
    expect(asked[0].q).toContain('„kürzer“');
  });
  it('stops when you stop', async () => {
    const stop = new AbortController();
    const ai: Ctx['ai'] = async () => (stop.abort(), 'x\nENDE');
    expect(await solve(ai, H, photos(8), { signal: stop.signal })).toEqual({ text: '', why: '', missing: '', cut: false });
  });
});

it('writes down the board, however many photos', async () => {
  const { ai, asked } = fake('Fotosynthese\n- Licht\nENDE', 'LEER\nENDE');
  expect(await boardNote(ai, photos(6), 'Biologie', o().signal)).toMatchObject({ text: 'Fotosynthese\n- Licht', cut: false });
  expect(asked.map((a) => a.o?.image?.length)).toEqual([5, 1]);
  expect(await boardNote(fake('LEER').ai, photos(1), '', o().signal)).toMatchObject({ text: '', why: 'Ich sehe auf dem Foto keine Schrift.' });
});
it('makes packs', () => expect(packs([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([[1, 2, 3], [4, 5, 6], [7]]));

describe('plain text', () => {
  it.each([
    ['## Nr. 3\n**Lösung:** x = 2', 'Nr. 3\nLösung: x = 2'],
    ['$x^2 + 3x - 4 = 0$', 'x² + 3x - 4 = 0'],
    ['\\[ x_{1,2} = \\frac{-3 \\pm \\sqrt{9 + 16}}{2} \\]', 'x1,2 = (-3 ± √(9 + 16))/2'],
    ['Also \\( x = 2 \\).\n\\[ y = 3 \\]\n  - bleibt', 'Also x = 2.\ny = 3\n  - bleibt'],
    ['\\frac{3}{4} \\cdot \\frac{x+1}{y}', '3/4 · (x+1)/y'],
    ['\\(a^{10} \\leq \\left(b\\right)^{n+1}\\)', 'a¹⁰ ≤ (b)ⁿ⁺¹'],
    ['f\'(x) = 2x^{-1}, x^3, e^x, x^{ab}', 'f\'(x) = 2x⁻¹, x³, e^x, x^ab'],
    ['x_1 = 3, H_2O, datei_2b', 'x₁ = 3, H₂O, datei_2b'],
    ['3 * 4 = 12 und 2*x', '3 · 4 = 12 und 2 · x'],
    ['* eins\n* zwei', '- eins\n- zwei'],
    ['Das kostet 5 $ und 10 $.', 'Das kostet 5 $ und 10 $.'],
    ['Gut gemacht! 🙂👍 Note 1', 'Gut gemacht!  Note 1'],
    ['| x | y |\n|---|---|\n| 1 | 2 |', 'x, y\n1, 2'],
    ['<think>hm</think>Ja', 'Ja'],
    ['*kursiv* und _so_', 'kursiv und _so_'],
    ['90^\\circ \\Rightarrow \\text{rechter Winkel}', '90° ⇒ rechter Winkel'],
  ])('%s', (from, to) => expect(clean(from)).toBe(to));
  it('leaves program code as it is', () => expect(clean('So:\n```python\na_1 = 3 * b ** 2\n# Kommentar\n```\n**Fertig**')).toBe('So:\na_1 = 3 * b ** 2\n# Kommentar\nFertig'));
});

it('writes every sign of a solution by hand', () => {
  const samples: Samples = Object.fromEntries(ALL.map((c) => [c, [[[[0.4, LINES.mid, 0.5, 0], [0.45, 0.6, 0.5, 20], [0.5, LINES.base, 0.5, 40]]]]]));
  const all = 'x² + 3x⁻¹⁰ = √(16) · 2 × 3 ≤ 5 ≥ 1 < 2 > 1 ≠ 7 ≈ 3 → ⇒ ± ∞ π 90° x₁ x^y [unleserlich] {a} 3*4 a_b α + β ½ ⇔ #1 |x|';
  const out = layOut(forHand(all), makeFont(samples), readSettings(null));
  expect(out).toMatchObject({ unknown: [], missing: [], replaced: [] });
  expect(out.pages[0].glyphs.length).toBeGreaterThan(80);
  // a small 2 that you haven't written is asked for as a 2
  const { 2: _, ...few } = samples;
  expect(layOut('x²', makeFont(few), readSettings(null))).toMatchObject({ missing: ['2'], unknown: [] });
});
