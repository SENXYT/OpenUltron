import { useEffect, useRef } from 'react';
import { ink, outline } from './ink';
import { LINES, point, type Point, type Stroke, type Variant } from './model';
import { fill } from './page';

/** A pen was here: from now on fingers and the palm draw nothing. */
export type PenOnly = { current: boolean };

const PEN = 0.034; // ink width in the field
// The S Pen's button (2) or the eraser end (32): takes the last stroke back instead of drawing.
const undoes = (e: React.PointerEvent) => (e.buttons & 34) !== 0 || e.button === 2 || e.button === 5;

type Props = {
  value: Variant;
  name: string; // for a screen reader
  active: boolean;
  penOnly: PenOnly;
  onStroke: (v: Variant) => void;
  onUndo: () => void;
  onIgnored: () => void; // a finger, while the pen writes
};

/** One square to write a character in. Remembers where the pen was, how hard it pressed and when. */
export function WritingField({ value, name, active, penOnly, onStroke, onUndo, onIgnored }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef<{ id: number; kind: string; box: DOMRect; start: number; pts: Stroke } | null>(null);
  const shown = useRef(value);
  shown.current = value;

  const draw = () => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.setTransform(c.width, 0, 0, c.width, 0, 0);
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#1d2a4d';
    for (const s of [...shown.current, ...(live.current ? [live.current.pts] : [])]) fill(ctx, outline(ink(s), PEN));
  };

  useEffect(draw, [value]);
  useEffect(() => {
    const c = canvas.current!;
    const fit = () => {
      const px = Math.round(c.clientWidth * Math.min(3, devicePixelRatio || 1));
      if (px && (c.width !== px || c.height !== px)) c.width = c.height = px; // a new canvas is 300 by 150
      if (live.current) live.current.box = c.getBoundingClientRect(); // you turned the tablet while writing
      draw();
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(c);
    return () => watch.disconnect();
  }, []);

  /** Takes in what the pen did since the last event; gives back how many points that were. */
  const take = (e: React.PointerEvent) => {
    const l = live.current!;
    const many = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const p of many.length ? many : [e.nativeEvent]) {
      const at = point((p.clientX - l.box.left) / l.box.width, (p.clientY - l.box.top) / l.box.height, p.pressure, p.timeStamp - l.start);
      const last = l.pts[l.pts.length - 1];
      if (!last || Math.hypot(at[0] - last[0], at[1] - last[1]) > 0.003) l.pts.push(at);
    }
  };
  /** The newest bit at once, without drawing the rest again. */
  const trace = (from: number) => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    const pts = live.current?.pts;
    if (!c || !ctx || !pts) return;
    ctx.setTransform(c.width, 0, 0, c.width, 0, 0);
    ctx.strokeStyle = '#1d2a4d';
    ctx.lineCap = 'round';
    const at = (p: Point) => [p[0], p[1]] as const;
    for (let i = Math.max(1, from); i < pts.length; i++) {
      ctx.lineWidth = PEN * (0.55 + 0.7 * Math.sqrt(pts[i][2]));
      ctx.beginPath();
      ctx.moveTo(...at(pts[i - 1]));
      ctx.lineTo(...at(pts[i]));
      ctx.stroke();
    }
  };
  const finish = (keep: boolean) => {
    const l = live.current;
    live.current = null;
    if (keep && l?.pts.length) onStroke([...shown.current, l.pts]);
    else draw();
  };

  return (
    <canvas
      ref={canvas}
      className={active ? 'hw-field on' : 'hw-field'}
      role="img"
      aria-label={name}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.pointerType === 'pen') penOnly.current = true;
        else if (penOnly.current) return onIgnored();
        if (live.current) {
          if (e.pointerType !== 'pen' || live.current.kind === 'pen') return; // a second finger
          finish(false); // the palm was there first
        }
        e.preventDefault();
        if (undoes(e)) return onUndo();
        try {
          e.currentTarget.setPointerCapture(e.pointerId); // goes on when the pen slips over the edge
        } catch { /* it has already lifted */ }
        live.current = { id: e.pointerId, kind: e.pointerType, box: e.currentTarget.getBoundingClientRect(), start: e.nativeEvent.timeStamp, pts: [] };
        take(e);
      }}
      onPointerMove={(e) => {
        if (e.pointerType === 'pen') penOnly.current = true; // it hovers before it writes, and the palm lands in between
        const l = live.current;
        if (l?.id !== e.pointerId) return;
        const from = l.pts.length;
        take(e);
        trace(from);
      }}
      onPointerUp={(e) => {
        if (live.current?.id !== e.pointerId) return;
        take(e);
        finish(true);
      }}
      onPointerCancel={(e) => live.current?.id === e.pointerId && finish(live.current.kind === 'pen')} // for a finger Android found a palm or a gesture
    />
  );
}

/** Top line, middle line, baseline, bottom line. */
export const Guides = () => (
  <svg className="hw-guides" viewBox="0 0 100 100" aria-hidden>
    {Object.entries(LINES).map(([k, y]) => <line key={k} className={k} x1="0" x2="100" y1={y * 100} y2={y * 100} />)}
  </svg>
);
