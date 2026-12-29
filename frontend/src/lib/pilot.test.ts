import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ calls: [] as [string, unknown][], fail: false, state: 'off', used: [] as unknown[] }));
vi.mock('@tauri-apps/api/core', () => ({
  Channel: class {},
  invoke: async (c: string, a: unknown) => {
    native.calls.push([c, a]);
    if (native.fail) throw { message: 'off' }; // as Android's plugins do
    return { said: 'Alarm set.', state: native.state, used: native.used };
  },
}));

import { loadLink } from './phone';
import { countsToday } from './limits';
import { fly, pilotAway, pilotRoutes, whenPilotReady } from './pilot';
import { CASES, passes } from './pilotTest';

const NV = `nvapi-${'a'.repeat(40)}`;
const link = { ...loadLink(), nvidia: NV, order: ['gemma'] };

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
});
afterEach(() => void vi.useRealTimers());

it('notices once when Android has started Pilot', async () => {
  vi.useFakeTimers();
  const ready = vi.fn();
  whenPilotReady(ready);
  await vi.advanceTimersByTimeAsync(3000);
  expect(ready).not.toHaveBeenCalled();
  native.state = 'ready';
  await vi.advanceTimersByTimeAsync(3000);
  expect(ready).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it('stays quiet once the card is closed', async () => {
  vi.useFakeTimers();
  native.state = 'ready';
  const ready = vi.fn();
  const stop = whenPilotReady(ready);
  vi.advanceTimersByTime(1000); // Android is asked, and the card closes before it answers
  stop();
  await vi.advanceTimersByTimeAsync(3000);
  expect(ready).not.toHaveBeenCalled();
  native.calls.length = 0;
});

it('hands the request and only cloud AIs to the phone', async () => {
  expect(pilotRoutes(link, {}).every((r) => r.url.startsWith('https://') && r.key === NV)).toBe(true);
  expect(pilotRoutes(link, {}).length).toBeGreaterThan(0);
  // A model that can find its way around a phone, not the light one that taps at random.
  expect(pilotRoutes(link, {})[0].body.model).toBe('nvidia/nemotron-3.5-super-vl-120b-a12b');
  expect(await fly('set an alarm', link, new AbortController().signal)).toBe('Alarm set.');
  expect(native.calls[0]).toMatchObject(['plugin:ultronpilot|fly', { request: 'set an alarm' }]);
});

it('says what is missing', async () => {
  native.calls.length = 0;
  expect(await fly('x', { ...link, nvidia: '' }, new AbortController().signal)).toContain('braucht einen Schlüssel');
  expect(native.calls).toEqual([]);
  native.fail = true;
  expect(await fly('x', link, new AbortController().signal)).toContain('ausgeschaltet');
});

it('has a second AI to ask when Google’s first one is overloaded', () => {
  const google = pilotRoutes({ ...link, nvidia: '', google: 'AIza-fake' }, {}).map((r) => r.body.model);
  expect(google).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
});

it('counts what Pilot asked, and says so when everyone who can steer has had enough', async () => {
  native.fail = false;
  native.used = [{ asked: 4, status: 429, retry: '600', body: '' }];
  const signal = new AbortController().signal;
  expect(pilotAway(link)).toBe('');
  await fly('x', link, signal);
  expect(countsToday()).toEqual({ NVIDIA: 4 });
  native.calls.length = 0;
  expect(await fly('x', link, signal)).toMatch(/Pilot geht gerade nicht.*Gratis-Limit.*Timer, Wecker/s);
  expect(native.calls).toEqual([]);
  native.used = [];
});

it('the steering test passes the right steps only', () => {
  const [open, type, sum, done] = CASES;
  expect(passes(open, 'open "Uhr"')).toBe(true);
  expect(passes(open, 'click "Kamera"')).toBe(false);
  expect(passes(type, 'type #2 "Katzen"\npress enter')).toBe(true);
  expect(passes(type, 'type #1 "Katzen"')).toBe(false);
  expect(passes(sum, 'click "7"\nclick "Plus"\nclick "2"\nclick "Ist gleich"')).toBe(true);
  expect(passes(sum, 'click "7"\nclick "2"\nclick "Plus"\nclick "Ist gleich"')).toBe(false);
  expect(passes(done, 'done "Der Dunkelmodus ist an."')).toBe(true);
  expect(passes(done, 'click "Dunkelmodus"')).toBe(false);
});
