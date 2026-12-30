/** A small PDF writer: A4 pages of filled shapes and lines, or of one photo. The writing stays sharp however far you zoom in. */
import { PAGE } from './layout';

const PT = 72 / 25.4;
const latin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

async function packed(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  const out = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate')); // zlib, which is what FlateDecode reads
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** A JPEG with three colours, as a canvas makes it. margin: millimetres of white around it. */
export type Photo = { jpeg: Uint8Array; w: number; h: number; margin?: number };

/** As big as fits on the page, in its middle. */
function placed({ w, h, margin = 0 }: Photo): string {
  const by = Math.min((PAGE.w - 2 * margin) / w, (PAGE.h - 2 * margin) / h);
  const [a, b] = [w * by, h * by];
  // the page counts from the top, a picture from its lower edge
  return `q ${a.toFixed(2)} 0 0 ${(-b).toFixed(2)} ${((PAGE.w - a) / 2).toFixed(2)} ${((PAGE.h + b) / 2).toFixed(2)} cm /P Do Q`;
}

/** `draw(i)` gives page i as PDF drawing commands in millimetres from the top left corner, or its photo. One page is in memory at a time. */
export async function pdf(count: number, draw: (i: number) => string | Photo | Promise<string | Photo>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const at: number[] = []; // where each object begins
  let size = 0;
  const add = (b: Uint8Array) => (parts.push(b), (size += b.length));
  const object = (id: number, text: string, stream?: Uint8Array) => {
    at[id] = size;
    add(latin(`${id} 0 obj\n${text}\n`));
    if (stream) {
      add(latin('stream\n'));
      add(stream);
      add(latin('\nendstream\n'));
    }
    add(latin('endobj\n'));
  };
  const [w, h] = [PAGE.w * PT, PAGE.h * PT].map((n) => n.toFixed(2));

  add(latin('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'));
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${count} /Kids [${Array.from({ length: count }, (_, i) => `${3 + i * 2} 0 R`).join(' ')}] >>`);
  let total = 3 + count * 2;
  for (let i = 0; i < count; i++) {
    const page = await draw(i);
    const photo = typeof page === 'string' ? null : page;
    const raw = latin(`${PT.toFixed(6)} 0 0 ${(-PT).toFixed(6)} 0 ${h} cm\n${photo ? placed(photo) : page}`);
    const small = await packed(raw);
    const body = small ?? raw;
    object(3 + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << ${photo ? `/XObject << /P ${total} 0 R >> ` : ''}>> /Contents ${4 + i * 2} 0 R >>`);
    object(4 + i * 2, `<< /Length ${body.length}${small ? ' /Filter /FlateDecode' : ''} >>`, body);
    if (photo) object(total++, `<< /Type /XObject /Subtype /Image /Width ${photo.w} /Height ${photo.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${photo.jpeg.length} >>`, photo.jpeg);
  }
  const xref = size;
  add(latin(`xref\n0 ${total}\n0000000000 65535 f \n${at.slice(1).map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));

  const out = new Uint8Array(size);
  let pos = 0;
  for (const p of parts) (out.set(p, pos), (pos += p.length));
  return out;
}
