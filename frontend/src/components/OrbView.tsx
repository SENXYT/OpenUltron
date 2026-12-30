/** The neural orb on its own, for a page that covers the usual one. */
import { useEffect, useRef } from 'react';
import { behind } from '../lib/behind';
import { NeuralOrb } from '../lib/neuralOrb';
import { OrbParams, resolveOrbState, type HudPhase, type OrbState } from '../lib/orbStates';

export function OrbView({ phase, accent, still }: { phase: HudPhase; accent: string; still: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef({ phase, accent, still });
  now.current = { phase, accent, still };
  useEffect(() => {
    const c = canvas.current!;
    const orb = NeuralOrb.create(c, 48000);
    if (!orb) return;
    const params = new OrbParams();
    let raf = 0, last = 0, t = 0, since = 0, state: OrbState = 'idle';
    const frame = (at: number) => {
      raf = requestAnimationFrame(frame);
      const { phase: p, accent: a, still: s } = now.current;
      if (orb.contextLost || behind() || document.hidden || at - last < (p === 'idle' ? 48 : 30)) return; // it may be on for hours
      const size = Math.round(c.clientWidth * Math.min(1.6, devicePixelRatio || 1));
      if (!size || s) return;
      if (c.width !== size) c.width = c.height = size;
      const is = resolveOrbState({ phase: p, effort: 'easy', tools: 0, wakeAt: -1e9, doneAt: -1e9, errorAt: -1e9, now: at });
      if (is !== state) (state = is), (since = at);
      const dt = last ? Math.min(0.1, (at - last) / 1000) : 0;
      last = at;
      t += dt;
      const level = 0.35 + 0.25 * Math.sin(at / 90) * Math.sin(at / 233);
      orb.render({ t, dt, params: params.step(state, dt), stateAge: (at - since) / 1000, amp: p === 'speaking' ? level : 0, listen: p === 'listening' ? 0.3 : 0, sinceWake: 1e3, sinceDone: 1e3, accent: a });
    };
    raf = requestAnimationFrame(frame);
    return () => (cancelAnimationFrame(raf), orb.dispose());
  }, []);
  return <canvas ref={canvas} aria-hidden />;
}
