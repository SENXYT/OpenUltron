/** Pilot on the phone: PilotService.kt reads the screen and taps; this hands it the request and the AIs to ask. */
import { DEVICE } from './device';
import { invoke } from '@tauri-apps/api/core';
import { errorText, pcKeys, routes, type CloudRoute } from './brain';
import { AiError, clockOf, counted, pause, restsUntil } from './limits';
import type { PhoneLink } from './phone';

/** old: Android 10 or earlier. off: not allowed yet in Android's Accessibility settings. */
export const pilotState = (): Promise<'old' | 'off' | 'ready'> =>
  invoke<{ state: 'old' | 'off' | 'ready' }>('plugin:ultronpilot|state').then((r) => r.state, () => 'old');
/** Calls [ready] once Android has started Pilot, which can take a moment after the switch (issue #377). Returns how to stop. */
export function whenPilotReady(ready: () => void): () => void {
  let stopped = false;
  const timer = setInterval(() => void pilotState().then((s) => {
    if (s !== 'ready' || stopped) return;
    stop();
    ready();
  }), 1000);
  const stop = () => {
    stopped = true;
    clearInterval(timer);
  };
  return stop;
}
export const allowPilot = () => invoke('plugin:ultronpilot|allow').catch(() => undefined);

/** The clouds that may drive, in your order: only those that did it reliably (lib/models.ts). Gemma never does. */
export const pilotRoutes = (link: PhoneLink, pc = pcKeys()): CloudRoute[] =>
  routes(link, pc, [], null, false, { temperature: 0, max_tokens: 400 }, true).filter((r): r is CloudRoute => 'url' in r);

/** Can anyone drive right now? '' when yes, else what to tell the user. */
export function pilotAway(link: PhoneLink, now = Date.now()): string {
  const all = pilotRoutes(link);
  const still = 'Timer, Wecker und die anderen Sofortbefehle gehen weiter.';
  if (!all.length) return `Pilot geht gerade nicht. Er braucht einen Schlüssel von Google, NVIDIA oder OpenRouter: Einstellungen, KI und Schlüssel. ${still}`;
  if (navigator.onLine === false) return `Pilot geht gerade nicht, weil kein Internet da ist. Gemma auf dem ${DEVICE} kann ihn nicht steuern. ${still}`;
  const back = all.map((r) => restsUntil(r.id, now));
  if (back.some((t) => !t)) return '';
  return `Pilot geht gerade nicht: Bei allen KIs, die ihn steuern können, ist das Gratis-Limit erreicht. Gemma auf dem ${DEVICE} kann das nicht. Nächster Versuch ab ${clockOf(Math.min(...back), now)}. ${still}`;
}

type Used = { asked: number; status: number; retry?: string; body?: string };

/** Does the request; resolves to what Ultron says at the end. */
export async function fly(request: string, link: PhoneLink, signal: AbortSignal): Promise<string> {
  const away = pilotAway(link);
  if (away) return away;
  const ways = pilotRoutes(link).filter((r) => !restsUntil(r.id));
  const halt = () => void invoke('plugin:ultronpilot|halt').catch(() => undefined);
  signal.addEventListener('abort', halt);
  try {
    const out = await invoke<{ said: string; used?: Used[] }>('plugin:ultronpilot|fly', { request, routes: ways.map((r) => ({ url: r.url, key: r.key, body: JSON.stringify(r.body) })) });
    // In the order we gave them: what each was asked, and whether it had enough.
    out.used?.forEach((u, i) => {
      if (!ways[i]) return;
      counted(ways[i].name, u.asked);
      if (u.status === 429 || u.status === 402) pause(ways[i].id, new AiError(u.status, u.retry, u.body));
    });
    return out.said;
  } catch (e) {
    return errorText(e) === 'off' ? 'Pilot ist in Androids Bedienungshilfen ausgeschaltet.' : 'Pilot konnte nicht starten. Prüfe deinen Schlüssel in den Einstellungen.';
  } finally {
    signal.removeEventListener('abort', halt);
  }
}
