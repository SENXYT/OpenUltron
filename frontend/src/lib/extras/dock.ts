/** On the charger: clock, weather, appointments and the orb over the whole screen (components/extras/DockPage.tsx). */
import { invoke } from '@tauri-apps/api/core';
import { behind } from '../behind';
import { onNativePhone } from '../phone';
import { bare, type Extra } from './types';

export type DockChoice = { auto: boolean; night: boolean; events: boolean };
const KEY = 'ultron.phone.dock';
export function dockChoice(): DockChoice {
  const usual = { auto: false, night: true, events: true };
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || '{}') ?? {};
    return Object.fromEntries(Object.entries(usual).map(([k, v]) => [k, typeof c[k] === 'boolean' ? c[k] : v])) as DockChoice;
  } catch {
    return usual;
  }
}
export const setDock = (c: DockChoice): void => localStorage.setItem(KEY, JSON.stringify(c));

export type Power = { charging: boolean; percent: number }; // percent -1: not known
export const power = (): Promise<Power> => invoke<Power>('plugin:ultrondock|power').catch(() => ({ charging: false, percent: -1 }));
/** The screen stays on, without Android's bars. dark: as dim as it gets. */
export const screen = (on: boolean, dark = false): void => void invoke('plugin:ultrondock|bright', { on, dark }).catch(() => undefined);
/** 22 to 6: dim and red, so it doesn't light up the room. */
export const isNight = (d: Date): boolean => d.getHours() >= 22 || d.getHours() < 6;

/** You said it yourself, so it stays when the cable comes out. */
let mine = false;
export const dockMine = (): boolean => mine;

const OPEN = /^(?:(?:starte?|öffne|zeige?|mach|aktiviere) (?:mir )?(?:den |die )?)?(?:lade(?:gerät|station|kabel)?[- ]?(?:modus|uhr|ansicht)|dock[- ]?modus|nachttisch(?:[- ]?(?:modus|uhr))|standby[- ]?modus|(?:große|vollbild)[- ]?uhr)(?: (?:an|ein|starten|öffnen|zeigen))?$/iu;

export const dock: Extra = {
  hears: (said) => OPEN.test(bare(said)),
  async answer(_, ctx) {
    mine = true;
    ctx.show('dock');
    return { said: 'Hier ist die Uhr. Tippe auf das Kreuz, um zurückzugehen.' };
  },
  listen(h) {
    if (!onNativePhone()) return () => undefined;
    let dead = false;
    void (async () => {
      while (!dead) {
        const e = await invoke<{ charging?: boolean; gone?: boolean }>('plugin:ultrondock|next').catch(() => null);
        if (dead || !e || e.gone) return;
        // Only over Ultron himself: never over what you are doing in another app.
        if (e.charging && dockChoice().auto && !behind()) (mine = false), h.show('dock');
      }
    })();
    return () => void (dead = true);
  },
};
