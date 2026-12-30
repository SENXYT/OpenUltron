/** Turns pen strokes into ink: a filled shape, wide where the pen pressed or went slowly, with round ends. */
import type { Stroke } from './model';

export type InkPoint = { x: number; y: number; k: number }; // k: how wide here, 1 is the pen's own width
export type Path = number[]; // x, y, x, y, … closed, all turning the same way: overlaps stay filled (nonzero)

const STEP = 0.018;

/** Evens out the pen's trembling and the tablet's uneven timing. Field units in, field units out. */
export function ink(stroke: Stroke): InkPoint[] {
  const pts = stroke.filter((p, i) => !i || Math.hypot(p[0] - stroke[i - 1][0], p[1] - stroke[i - 1][1]) > 0.0005);
  if (pts.length < 2) return pts.map(([x, y, p]) => ({ x, y, k: 1.2 * press(p) }));
  const out: InkPoint[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b, c, d] = [pts[i - 1] ?? pts[i], pts[i], pts[i + 1], pts[i + 2] ?? pts[i + 1]];
    const len = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const slow = 1 / (1 + 0.18 * (Math.min(4, len / Math.max(1, c[3] - b[3]) / 0.003) - 1)); // 0.003 fields per ms: usual speed
    const n = Math.max(1, Math.round(len / STEP));
    for (let j = 0; j < n; j++) {
      const t = j / n;
      const curve = (p: number, q: number, r: number, s: number) => q + 0.5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (3 * (q - r) + s - p))); // Catmull-Rom
      out.push({ x: curve(a[0], b[0], c[0], d[0]), y: curve(a[1], b[1], c[1], d[1]), k: press(b[2] + (c[2] - b[2]) * t) * slow });
    }
  }
  const last = pts[pts.length - 1];
  out.push({ x: last[0], y: last[1], k: out[out.length - 1].k });
  let soft = out;
  for (let pass = 0; pass < 6; pass++)
    soft = soft.map((p, i, all) => {
      const a = all[i - 1];
      const b = all[i + 1];
      if (!a || !b) return { ...p, k: a || b ? (p.k + (a ?? b).k) / 2 : p.k };
      return pass < 2 ? { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4, k: (a.k + p.k + b.k) / 3 } : { ...p, k: (a.k + p.k + b.k) / 3 };
    });
  if (soft.length < 5) return soft.map((p) => ({ ...p, k: 1.2 * press(Math.max(...pts.map((q) => q[2]))) })); // a dot
  // the pen lands and lifts: the ends are a little thinner
  return soft.map((p, i) => ({ ...p, k: p.k * (0.8 + 0.2 * Math.min(1, Math.min(i, soft.length - 1 - i) / 4)) }));
}
const press = (p: number) => 0.55 + 0.7 * Math.sqrt(Math.min(1, Math.max(0, p)));

/** The outline of a line of ink. `pen` is its width in the units of the points; `fine` is how exact the edge has to be. */
export function outline(pts: InkPoint[], pen: number, fine = 0): Path[] {
  if (!pts.length) return [];
  const r = (p: InkPoint) => (p.k * pen) / 2;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const paths = [disc(first.x, first.y, r(first))];
  if (pts.length < 2) return paths;
  paths.push(disc(last.x, last.y, r(last)));
  const left: Path = [];
  const right: Path = [];
  let nx = 0;
  let ny = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const a = pts[i - 1] ?? p;
    const b = pts[i + 1] ?? p;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-9) [nx, ny] = [-dy / len, dx / len]; // else the pen turned right round: keep the side it was on
    left.push(p.x + nx * r(p), p.y + ny * r(p));
    right.push(p.x - nx * r(p), p.y - ny * r(p));
    if (a !== p && b !== p) {
      const [ux, uy, vx, vy] = [p.x - a.x, p.y - a.y, b.x - p.x, b.y - p.y];
      const turn = Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
      if (turn * r(p) > 0.8 * Math.min(Math.hypot(ux, uy), Math.hypot(vx, vy))) paths.push(disc(p.x, p.y, r(p))); // a turn tighter than the pen would leave a hole
    }
  }
  const back: Path = [];
  const other = thin(right, fine);
  for (let i = other.length - 2; i >= 0; i -= 2) back.push(other[i], other[i + 1]);
  paths.push([...thin(left, fine), ...back]);
  return paths;
}

function disc(x: number, y: number, r: number): Path {
  const out: Path = [];
  for (let i = 0; i < 16; i++) out.push(x + r * Math.cos((i * Math.PI) / 8), y - r * Math.sin((i * Math.PI) / 8));
  return out;
}

/** Leaves out points the eye can't tell from a straight line (Douglas-Peucker). */
export function thin(line: Path, fine: number): Path {
  const n = line.length / 2;
  if (!fine || n < 3) return line;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const todo = [[0, n - 1]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    const [ax, ay] = [line[a * 2], line[a * 2 + 1]];
    const [dx, dy] = [line[b * 2] - ax, line[b * 2 + 1] - ay];
    const len = dx * dx + dy * dy;
    let far = 0;
    let at = 0;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = [line[i * 2] - ax, line[i * 2 + 1] - ay];
      const t = len ? Math.min(1, Math.max(0, (px * dx + py * dy) / len)) : 0;
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d > far) [far, at] = [d, i];
    }
    if (far > fine) {
      keep[at] = 1;
      todo.push([a, at], [at, b]);
    }
  }
  return line.filter((_, i) => keep[i >> 1]);
}
