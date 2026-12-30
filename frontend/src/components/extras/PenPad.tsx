/** A sheet to write on. The strokes are kept in widths of the sheet, so they fit again after you turn the tablet. */
import { useEffect, useRef } from 'react';

export type Line = { x: number; y: number; k: number }[]; // k: how hard, 0 to 1
const INK = '#1d2a4d';
const wide = (k: number) => 0.0016 + 0.0032 * Math.sqrt(k);

function paint(ctx: CanvasRenderingContext2D, line: Line, from = 1) {
  ctx.strokeStyle = ctx.fillStyle = INK;
  ctx.lineCap = 'round';
  if (line.length === 1) {
    ctx.beginPath();
    ctx.arc(line[0].x, line[0].y, wide(line[0].k), 0, 7);
    ctx.fill();
  }
  for (let i = Math.max(1, from); i < line.length; i++) {
    ctx.lineWidth = wide(line[i].k);
    ctx.beginPath();
    ctx.moveTo(line[i - 1].x, line[i - 1].y);
    ctx.lineTo(line[i].x, line[i].y);
    ctx.stroke();
  }
}

/** What you wrote, cut out, dark on white: a data URL for the AI. */
export function picture(lines: Line[], longest = 1600): string {
  const all = lines.flat();
  const [x0, x1, y0, y1] = [Math.min(...all.map((p) => p.x)), Math.max(...all.map((p) => p.x)), Math.min(...all.map((p) => p.y)), Math.max(...all.map((p) => p.y))];
  const edge = 0.03;
  const [w, h] = [x1 - x0 + 2 * edge, y1 - y0 + 2 * edge];
  const scale = Math.min(1600, longest / Math.max(w, h));
  const c = Object.assign(document.createElement('canvas'), { width: Math.ceil(w * scale), height: Math.ceil(h * scale) });
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.setTransform(scale, 0, 0, scale, (edge - x0) * scale, (edge - y0) * scale);
  lines.forEach((l) => paint(ctx, l));
  return c.toDataURL('image/jpeg', 0.9);
}

export function PenPad({ lines, onLines }: { lines: Line[]; onLines: (l: Line[]) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef<{ id: number; pen: boolean; box: DOMRect; line: Line } | null>(null);
  const penOnly = useRef(false); // a pen was here: the palm draws nothing any more
  const shown = useRef(lines);
  shown.current = lines;

  const draw = () => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(c.width, 0, 0, c.width, 0, 0);
    for (const l of [...shown.current, ...(live.current ? [live.current.line] : [])]) paint(ctx, l);
  };
  useEffect(draw, [lines]);
  useEffect(() => {
    const c = canvas.current!;
    const fit = () => {
      const by = Math.min(2, devicePixelRatio || 1);
      const [w, h] = [Math.round(c.clientWidth * by), Math.round(c.clientHeight * by)];
      if (w && (c.width !== w || c.height !== h)) Object.assign(c, { width: w, height: h });
      if (live.current) live.current.box = c.getBoundingClientRect();
      draw();
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(c);
    return () => watch.disconnect();
  }, []);

  const take = (e: React.PointerEvent) => {
    const l = live.current!;
    const from = l.line.length;
    const many = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const p of many.length ? many : [e.nativeEvent]) {
      const at = { x: (p.clientX - l.box.left) / l.box.width, y: (p.clientY - l.box.top) / l.box.width, k: p.pressure || 0.5 };
      const last = l.line[l.line.length - 1];
      if (!last || Math.hypot(at.x - last.x, at.y - last.y) > 0.0008) l.line.push(at);
    }
    const c = canvas.current!;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(c.width, 0, 0, c.width, 0, 0);
    paint(ctx, l.line, from);
  };
  const end = (keep: boolean) => {
    const l = live.current;
    live.current = null;
    if (keep && l?.line.length) onLines([...shown.current, l.line]);
    else draw();
  };
  return (
    <canvas
      ref={canvas}
      className="xr-pad"
      role="img"
      aria-label={lines.length ? 'Blatt, beschrieben' : 'Leeres Blatt zum Schreiben'}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        const pen = e.pointerType === 'pen';
        if (pen) penOnly.current = true;
        else if (penOnly.current) return;
        if (live.current) {
          if (!pen || live.current.pen) return;
          end(false); // the palm was there first
        }
        e.preventDefault();
        if ((e.buttons & 34) !== 0) return onLines(shown.current.slice(0, -1)); // the button on the pen, or its eraser
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch { /* lifted already */ }
        live.current = { id: e.pointerId, pen, box: e.currentTarget.getBoundingClientRect(), line: [] };
        take(e);
      }}
      onPointerMove={(e) => {
        if (e.pointerType === 'pen') penOnly.current = true;
        if (live.current?.id === e.pointerId) take(e);
      }}
      onPointerUp={(e) => {
        if (live.current?.id !== e.pointerId) return;
        take(e);
        end(true);
      }}
      onPointerCancel={(e) => live.current?.id === e.pointerId && end(live.current.pen)}
    />
  );
}
