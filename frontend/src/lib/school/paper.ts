/** School papers as PDF: in your handwriting or typed, with the photos behind it. */
import { PAGE, type Page } from '../hand/layout';
import { makePdf, type Sheet } from '../hand/page';
import type { Photo } from '../hand/pdf';

/** Lines no wider than the page. What begins with a dash or a number is set in. A word longer than a line is cut. */
export function wrap(text: string, width: number, measure: (s: string) => number): { text: string; indent: number }[] {
  const out: { text: string; indent: number }[] = [];
  for (const paragraph of text.split('\n')) {
    const [, lead, rest] = /^(\s*(?:(?:[-–•]|\d{1,3}[.)]|[a-z]\)) +)?)(.*)$/.exec(paragraph)!;
    const indent = lead ? Math.min(width / 3, measure(lead)) : 0;
    let line = lead, first = true, empty = true;
    const push = () => (out.push({ text: line, indent: first ? 0 : indent }), (line = ''), (first = false), (empty = true));
    const room = () => width - (first ? 0 : indent);
    for (let word of rest.split(/ +/).filter(Boolean)) {
      if (!empty && measure(`${line} ${word}`) > room()) push();
      while (empty && measure(line + word) > room() && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && measure(line + word.slice(0, n)) > room()) n--;
        line += word.slice(0, n);
        word = word.slice(n);
        push();
      }
      line += empty ? word : ` ${word}`;
      empty = false;
    }
    push();
  }
  return out;
}

const PX = 200 / 25.4; // 200 dots per inch
const [LEFT, TOP, SIZE, STEP] = [20, 22, 4.3, 6.6]; // mm
/** Typed pages, as pictures: so every sign of a formula or another alphabet comes out as the tablet shows it. */
export async function typedPages(title: string, text: string): Promise<Photo[]> {
  const c = document.createElement('canvas');
  [c.width, c.height] = [Math.round(PAGE.w * PX), Math.round(PAGE.h * PX)];
  const g = c.getContext('2d')!;
  const font = (weight: number, size: number) => (g.font = `${weight} ${(size * PX).toFixed(1)}px "Geist Variable", Roboto, sans-serif`);
  const width = (PAGE.w - 2 * LEFT) * PX;
  const lines: { text: string; indent: number; head?: boolean }[] = [];
  if (title) {
    font(600, SIZE * 1.3);
    lines.push(...wrap(title, width, (s) => g.measureText(s).width).map((l) => ({ ...l, head: true })), { text: '', indent: 0 });
  }
  font(400, SIZE);
  lines.push(...wrap(text.replace(/\t/g, '    '), width, (s) => g.measureText(s).width));
  const each = Math.floor((PAGE.h - 2 * TOP) / STEP) + 1;
  const out: Photo[] = [];
  try {
    for (let i = 0; i < lines.length; i += each) {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#1b1b1d';
      lines.slice(i, i + each).forEach((l, n) => {
        font(l.head ? 600 : 400, l.head ? SIZE * 1.3 : SIZE);
        g.fillText(l.text, LEFT * PX + l.indent, (TOP + n * STEP) * PX);
      });
      out.push(await photoOf(await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no memory'))), 'image/jpeg', 0.9)), 0, c.width, c.height));
    }
  } finally {
    c.width = c.height = 0;
  }
  return out;
}

/** A photo for a page of its own. Only JPEGs a canvas made (files.ts: shrink). */
export async function photoOf(file: Blob, margin = 10, w = 0, h = 0): Promise<Photo> {
  if (!w) {
    const image = await createImageBitmap(file);
    [w, h] = [image.width, image.height];
    image.close();
  }
  return { jpeg: new Uint8Array(await file.arrayBuffer()), w, h, margin };
}

/** hand: the pages you see in the preview. */
export const paper = async (hand: { pages: Page[]; sheet: Sheet } | null, title: string, text: string, photos: Blob[], onPage: (i: number) => void): Promise<Blob> => {
  const typed = hand ? [] : await typedPages(title, text);
  const behind: Photo[] = [];
  for (const p of photos) behind.push(await photoOf(p));
  return new Blob([(await makePdf(hand?.pages ?? [], hand?.sheet ?? { paper: 'blank', color: '#000000', pen: 0.5 }, onPage, [...typed, ...behind])) as BlobPart], { type: 'application/pdf' });
};
