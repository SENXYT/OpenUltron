/**
 * A list of yours in localStorage. Every entry knows when it was last changed, and what you delete leaves a mark for a
 * while: so two devices can bring their lists together, and the newer word wins.
 */
export const KEPT = 'ultron:kept'; // a window event: one of the lists changed
export type Row = { id: string; edited?: number };
type Gone = { id: string; edited: number; gone: true };

const MARKS = 120 * 24 * 3_600_000; // a device that was away for longer may bring something deleted back
const isGone = (r: Row): r is Gone => (r as Gone).gone === true;
/** The same whatever the order of its fields, and without the time it was changed. */
const words = (r: Row) => JSON.stringify(Object.entries(r).filter(([k, v]) => k !== 'edited' && v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));
export const tellKept = () => void (typeof window !== 'undefined' && window.dispatchEvent?.(new Event(KEPT)));

/** The time of a change the app made by itself: whatever you decided, on any device, is newer. */
export const QUIET = 1;

export type Shelf<T extends Row> = {
  key: string;
  read(): T[];
  /** The whole list as it shall be. What is missing counts as deleted. false: no room for it. now: QUIET for what nobody decided. */
  save(list: T[], now?: number): boolean;
  /** Everything with the marks, for the other device. */
  rows(): Row[];
  /** What the other device has. true: something here changed. Throws when there is no room. */
  merge(rows: unknown, now?: number): boolean;
};

/** join: two versions of one entry, when more than the newer one shall stay. */
export function shelf<T extends Row>(key: string, valid: (x: Record<string, unknown>) => boolean, join?: (newer: T, older: T) => T): Shelf<T> {
  const usable = (list: unknown): Row[] =>
    Array.isArray(list) ? list.filter((r): r is Row => !!r && typeof r === 'object' && typeof r.id === 'string' && !!r.id && (isGone(r) ? typeof r.edited === 'number' : valid(r as Record<string, unknown>))) : [];
  const rows = (): Row[] => {
    try {
      return usable(JSON.parse(localStorage.getItem(key) || '[]'));
    } catch {
      return [];
    }
  };
  const read = () => rows().filter((r) => !isGone(r)) as T[];
  const write = (all: Row[], now: number) => {
    localStorage.setItem(key, JSON.stringify(all.filter((r) => !isGone(r) || now - r.edited < MARKS)));
    tellKept();
  };
  return {
    key,
    read,
    rows,
    save(list, now = Date.now()) {
      const before = new Map(rows().map((r) => [r.id, r]));
      const next: Row[] = list.map((r) => {
        const old = before.get(r.id);
        before.delete(r.id);
        return old && words(old) === words(r) ? old : { ...r, edited: Math.max(now, (old?.edited ?? 0) + 1) };
      });
      const marks = [...before.values()].map((r) => (isGone(r) ? r : { id: r.id, edited: Math.max(now, (r.edited ?? 0) + 1), gone: true }));
      try {
        write([...next, ...marks], now);
        return true;
      } catch {
        return false;
      }
    },
    merge(theirs, now = Date.now()) {
      const all = new Map(rows().map((r) => [r.id, r]));
      let changed = false;
      for (const r of usable(theirs)) {
        const mine = all.get(r.id);
        const [a, b] = [r.edited ?? 0, mine?.edited ?? 0];
        // The same moment: both devices must choose the same one.
        const stays = !!mine && (a < b || (a === b && words(r) <= words(mine)));
        let best: Row = stays ? mine! : r;
        if (join && mine && !isGone(mine) && !isGone(r)) {
          const both = join(best as T, (stays ? r : mine) as T);
          if (words(both) !== words(best)) best = { ...both, edited: Math.max(a, b) + 1 };
        }
        if (best === mine) continue;
        all.set(r.id, best);
        changed = true;
      }
      if (changed) write([...all.values()], now);
      return changed;
    },
  };
}
