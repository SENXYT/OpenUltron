/** How long the last answers took, to find out where it is slow. Only times and names of AIs, never words. Stays on the tablet. */
const KEY = 'ultron.pace';
export type Pace = { at: number; heard?: number; first?: number; who?: string; hard?: boolean; note?: string };

export function paces(): Pace[] {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
}
export function pace(p: Pace): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...paces(), p].slice(-30)));
  } catch {
    /* full: only a measurement is lost */
  }
}
const sec = (ms: number) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
/** One line for the list in Settings. */
export const paceLine = (p: Pace): string =>
  [p.heard !== undefined && `Zuhören ${sec(p.heard)}`, p.first !== undefined && `erstes Wort nach ${sec(p.first)}`, p.who, p.hard && 'gründlich', p.note].filter(Boolean).join(' · ');
