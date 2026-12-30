/** From a text to files in your handwriting: how you like it to look, laid out on pages, as PDF or pictures. */
import { write, type Font, type Page, type Paper, type Written } from './layout';
import { makePdf, makePng, type Sheet } from './page';
import type { Photo } from './pdf';
import { base64, type Out } from './share';

export type Ink = 'blue' | 'black' | 'red' | 'green' | 'own';
export const INKS: Record<Exclude<Ink, 'own'>, [name: string, color: string]> = { blue: ['Blau', '#1c3f94'], black: ['Schwarz', '#1b1b1d'], red: ['Rot', '#bf2418'], green: ['Grün', '#1d6b3c'] };
export type Settings = { paper: Paper; ink: Ink; hue: number; size: number; pen: number; lively: number; cursive: boolean; as: 'pdf' | 'png'; words: number; letters: number; slant: number; lines: number };
const DEFAULTS: Settings = { paper: 'lined', ink: 'blue', hue: 285, size: 10, pen: 0.5, lively: 0.5, cursive: false, as: 'pdf', words: 1, letters: 1, slant: 0, lines: 1 };
const KEY = 'ultron.hand';
export const MOST_PAGES = 30;

export function readSettings(raw: string | null): Settings {
  let s: Partial<Settings>;
  try {
    s = (JSON.parse(raw ?? '{}') as Partial<Settings> | null) ?? {};
  } catch {
    s = {};
  }
  const num = (n: unknown, lo: number, hi: number, or: number) => (typeof n === 'number' && n >= lo && n <= hi ? n : or);
  return {
    paper: ['blank', 'lined', 'squared'].includes(s.paper as string) ? s.paper! : DEFAULTS.paper,
    ink: s.ink === 'own' || Object.keys(INKS).includes(s.ink as string) ? s.ink! : DEFAULTS.ink,
    hue: num(s.hue, 0, 359, DEFAULTS.hue),
    size: num(s.size, 7, 18, DEFAULTS.size),
    pen: num(s.pen, 0.2, 1.2, DEFAULTS.pen),
    lively: num(s.lively, 0, 1, DEFAULTS.lively),
    cursive: s.cursive === true,
    as: s.as === 'png' ? 'png' : 'pdf',
    words: num(s.words, 0.6, 1.4, DEFAULTS.words),
    letters: num(s.letters, 0.4, 1.6, DEFAULTS.letters),
    slant: num(s.slant, -0.3, 0.3, DEFAULTS.slant),
    lines: num(s.lines, 0.85, 1.4, DEFAULTS.lines),
  };
}
export const loadSettings = (): Settings => readSettings(localStorage.getItem(KEY));
export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch { /* full: only this time then */ }
}
/** Dark enough to read on white, whatever the hue. */
export function hueColor(h: number): string {
  const part = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (0.34 - 0.24 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${part(0)}${part(8)}${part(4)}`;
}

export const sheetOf = (s: Settings): Sheet => ({ paper: s.paper, color: s.ink === 'own' ? hueColor(s.hue) : INKS[s.ink][1], pen: s.pen });
type Look = Pick<Settings, 'paper' | 'size' | 'pen' | 'lively' | 'cursive' | 'words' | 'letters' | 'slant' | 'lines'>;
export const layOut = (text: string, font: Font, s: Look, seed = 1): Written => write(text, font, { ...s, seed });

/** One PDF, or a picture of every page. photos: pages of their own at the end of the PDF. */
export async function* filesOf(pages: Page[], sheet: Sheet, as: 'pdf' | 'png', name: string, step: (i: number) => void, photos: Photo[] = []): AsyncGenerator<Out> {
  if (as === 'pdf') return yield { name: `${name}.pdf`, mime: 'application/pdf', data: await base64(new Blob([(await makePdf(pages, sheet, step, photos)) as BlobPart])) };
  for (const [i, p] of pages.entries()) {
    step(i);
    yield { name: `${name}${pages.length > 1 ? ` Seite ${i + 1}` : ''}.png`, mime: 'image/png', data: await base64(await makePng(p, sheet)) };
  }
}

const SAY: Record<string, string> = {
  '[': '(', ']': ')', '{': '(', '}': ')', '|': '/', '\\': '/', '_': '-', '*': '·', '•': '-', '⋅': '·', '∙': '·', '÷': ':', '←': '<-', '↔': '<->', '⇔': '<=>', '⟹': '⇒', '⟶': '→', '#': 'Nr. ', '§': 'Paragraf ', '$': 'Dollar', '£': 'Pfund',
  'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'ε': 'epsilon', 'η': 'eta', 'θ': 'theta', 'λ': 'lambda', 'μ': 'my', 'µ': 'my', 'ρ': 'rho', 'σ': 'sigma', 'τ': 'tau', 'φ': 'phi', 'ϕ': 'phi', 'ω': 'omega',
  'Δ': 'Delta', 'Σ': 'Summe', '∑': 'Summe', 'Ω': 'Ohm', 'Φ': 'Phi', '∫': 'Integral', '∈': ' aus ', '½': '1/2', '¼': '1/4', '¾': '3/4',
};
/** Signs nobody can write from your samples, said with those you have. Anything else stays and leaves a gap you are told about. */
export const forHand = (text: string): string => text.replace(/[^\p{L}\p{N}\s]|[α-ωΑ-Ωµϕ½¼¾]/gu, (c) => SAY[c] ?? c);
