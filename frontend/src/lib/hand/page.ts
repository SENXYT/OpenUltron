/** Draws a finished page: on a canvas (preview, PNG) or as PDF commands. */
import type { Path } from './ink';
import { PAGE, RULE, shapesOf, type Page, type Paper } from './layout';
import { pdf, type Photo } from './pdf';

export type Sheet = { paper: Paper; color: string; pen: number };

const LINE = { color: '#b9cbe2', width: 0.18 };

/** The printed lines: x1, y1, x2, y2. */
export function rules(paper: Paper): number[][] {
  if (paper === 'blank') return [];
  const { step, first } = RULE[paper];
  const out: number[][] = [];
  for (let y = first; y <= PAGE.h - (paper === 'lined' ? 6 : 0); y += step) out.push([0, y, PAGE.w, y]);
  if (paper === 'squared') for (let x = step; x < PAGE.w; x += step) out.push([x, 0, x, PAGE.h]);
  return out;
}

/** `scale`: pixels per millimetre. `gaps`: shows where a character is missing, only in the preview. */
export function drawPage(ctx: CanvasRenderingContext2D, page: Page, look: Sheet, scale: number, gaps = false) {
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, PAGE.w, PAGE.h);
  ctx.strokeStyle = LINE.color;
  ctx.lineWidth = Math.max(LINE.width, 0.8 / scale);
  ctx.beginPath();
  for (const [a, b, c, d] of rules(look.paper)) (ctx.moveTo(a, b), ctx.lineTo(c, d));
  ctx.stroke();
  ctx.fillStyle = look.color;
  for (const g of page.glyphs) fill(ctx, shapesOf(g, look.pen));
  if (!gaps) return;
  ctx.fillStyle = 'rgba(255,42,31,.2)';
  for (const g of page.gaps) ctx.fillRect(g.x, g.y - g.w, g.w, g.w);
}

export function fill(ctx: CanvasRenderingContext2D, paths: Path[]) {
  ctx.beginPath();
  for (const p of paths) {
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    ctx.closePath();
  }
  ctx.fill('nonzero');
}

const rgb = (hex: string) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
const mm = (n: number) => String(Math.round(n * 100) / 100);

/** One page as PDF commands. */
export function commands(page: Page, look: Sheet): string {
  const out = [`${rgb(LINE.color)} RG ${LINE.width} w`];
  for (const [a, b, c, d] of rules(look.paper)) out.push(`${a} ${b} m ${c} ${d} l`);
  out.push('S', `${rgb(look.color)} rg`);
  for (const g of page.glyphs) {
    for (const p of shapesOf(g, look.pen)) {
      let s = `${mm(p[0])} ${mm(p[1])} m`;
      for (let i = 2; i < p.length; i += 2) s += ` ${mm(p[i])} ${mm(p[i + 1])} l`;
      out.push(s + ' h');
    }
    out.push('f');
  }
  return out.join('\n');
}

const breath = () => new Promise((r) => setTimeout(r)); // lets the screen show how far it is

/** photos: a page for each, after the writing. */
export const makePdf = (pages: Page[], look: Sheet, onPage: (i: number) => void, photos: Photo[] = []) =>
  pdf(pages.length + photos.length, async (i) => {
    if (i >= pages.length) return photos[i - pages.length];
    onPage(i);
    await breath();
    return commands(pages[i], look);
  });

const DPI = 200;
export async function makePng(page: Page, look: Sheet): Promise<Blob> {
  await breath();
  const scale = DPI / 25.4;
  const c = document.createElement('canvas');
  [c.width, c.height] = [Math.round(PAGE.w * scale), Math.round(PAGE.h * scale)];
  try {
    drawPage(c.getContext('2d')!, page, look, scale);
    const png = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
    if (!png) throw new Error('no memory');
    return png;
  } finally {
    c.width = c.height = 0; // gives the memory back at once
  }
}
