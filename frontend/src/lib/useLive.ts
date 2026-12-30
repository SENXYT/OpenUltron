import { useCallback, useEffect, useRef, useState } from 'react';
import { liveAwake, liveBusy, liveReady, liveSet, liveStart, liveState, liveWoken, type Live, type LiveLook, type Woken } from './live';
import { behind } from './behind';
import { onNativePhone } from './phone';
import { onSteps, steps } from './steps';

const LOOKS: Record<string, LiveLook> = { idle: 'idle', listening: 'listen', thinking: 'think', speaking: 'speak' };

/**
 * "Ultron läuft": the service (LiveService.kt) waits for its name or a tap on the floating orb, here we do the rest.
 * Only one of the two may hold the microphone: ours while the phase isn't idle.
 */
export function useLive(phase: string, screenOn: boolean, onWoken: (by: 'word' | 'orb') => void, onStopped: () => void) {
  const [live, setLive] = useState<Live | null>(null);
  const on = !!live?.on;
  const woken = useRef(onWoken);
  woken.current = onWoken;
  const stopped = useRef(onStopped);
  stopped.current = onStopped;
  const refresh = useCallback(() => liveState().then((s) => (setLive(s), s)), []);

  useEffect(() => {
    if (!onNativePhone()) return;
    // Android ended it, or the tablet was restarted: you didn't switch it off, so it runs again.
    void refresh().then((s) => {
      if (s?.wanted && !s.on && !behind()) void liveStart({ orb: s.orb, word: s.wordOn }).then(setLive, () => undefined);
    });
    const seen = () => void (!behind() && refresh());
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [refresh]);

  useEffect(() => {
    if (!on) return;
    let dead = false;
    void (async () => {
      while (!dead) {
        const by: Woken = await liveWoken().catch(() => 'stop' as const);
        if (dead || by === 'replaced') return;
        if (by === 'stop') {
          stopped.current(); // off means off: no more talking or listening either
          return void refresh();
        }
        woken.current(by);
      }
    })();
    return () => void (dead = true);
  }, [on, refresh]);

  useEffect(() => {
    if (!on) return;
    void liveSet({ look: LOOKS[phase] ?? 'idle' }).catch(() => undefined);
    if (phase === 'idle') return void liveReady().catch(() => undefined);
    const busy = () => void liveBusy().catch(() => undefined);
    busy();
    const still = setInterval(busy, 30_000); // a long answer: the service would listen again by itself
    return () => clearInterval(still);
  }, [on, phase]);

  // The notification says what he is doing, if you are in another app.
  useEffect(() => {
    if (!on) return;
    let last = '';
    return onSteps(() => {
      const now = steps().find((s) => s.is === 'now')?.text ?? '';
      if (now !== last) void liveSet({ step: (last = now) }).catch(() => undefined);
    });
  }, [on]);

  useEffect(() => {
    if (onNativePhone()) void liveAwake(on && screenOn).catch(() => undefined);
  }, [on, screenOn]);

  return { live, setLive, refresh };
}
