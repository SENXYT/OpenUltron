import { beforeEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ next: [] as ((e: object) => void)[], behind: false }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: (c: string) => (c.endsWith('|next') ? new Promise((r) => native.next.push(r)) : Promise.resolve({})) }));
vi.mock('../phone', async (real) => ({ ...(await real<object>()), onNativePhone: () => true }));
vi.mock('../behind', () => ({ behind: () => native.behind }));
import { dock, dockChoice, isNight, setDock } from './dock';
import type { Hooks } from './types';

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  native.next = [];
  native.behind = false;
});
const later = () => new Promise((r) => setTimeout(r));

it('opens when you ask for it', () => {
  for (const s of ['Ladegerät-Modus', 'Starte den Lademodus', 'Zeig mir die große Uhr', 'Nachttischuhr', 'Ultron, öffne den Ladegerätmodus']) expect(dock.hears(s), s).toBe(true);
  for (const s of ['Lädt das Tablet?', 'Wie spät ist es?', 'Wo ist mein Ladegerät?', 'Stell die Uhr', 'Starte den Pilotmodus']) expect(dock.hears(s), s).toBe(false);
});
it('comes with the cable only if you want, and only over Ultron', async () => {
  const show = vi.fn();
  const stop = dock.listen!({ show } as unknown as Hooks);
  const plug = async (charging: boolean) => (native.next.pop()!({ charging }), later());
  await plug(true);
  expect(show).not.toHaveBeenCalled();
  setDock({ ...dockChoice(), auto: true });
  await plug(false);
  native.behind = true;
  await plug(true);
  expect(show).not.toHaveBeenCalled();
  native.behind = false;
  await plug(true);
  expect(show).toHaveBeenCalledOnce();
  stop();
});
it('keeps its settings and knows the night', () => {
  localStorage.setItem('ultron.phone.dock', '{"auto":"ja","events":false}');
  expect(dockChoice()).toEqual({ auto: false, night: true, events: false });
  localStorage.setItem('ultron.phone.dock', 'null');
  expect(dockChoice().night).toBe(true);
  expect([21, 22, 5, 6].map((h) => isNight(new Date(2026, 0, 1, h)))).toEqual([false, true, true, false]);
});
