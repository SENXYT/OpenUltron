import { beforeEach, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ calls: [] as unknown[][], answer: undefined as unknown, fail: '' }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (c: string, a?: unknown) => {
    native.calls.push(a === undefined ? [c] : [c, a]);
    if (native.fail) throw { message: native.fail }; // as Android's plugins do
    return native.answer;
  },
}));

import { errorText } from './brain';
import { liveAllowOrb, liveAwake, liveBusy, liveFront, liveReady, liveSet, liveStart, liveState, liveStop, liveWoken } from './live';

beforeEach(() => {
  native.calls.length = 0;
  native.answer = undefined;
  native.fail = '';
});

const STATE = { on: true, wanted: true, orb: true, wordOn: true, mic: true, notes: false, overlay: true, word: true, locked: false };

it('hands on the state, and null where there is none', async () => {
  native.answer = STATE;
  expect(await liveState()).toEqual(STATE);
  native.fail = 'plugin ultronlive not found';
  expect(await liveState()).toBeNull();
});

it('starts with your choice, and says why it can’t', async () => {
  native.answer = STATE;
  expect(await liveStart({ orb: true, word: false })).toEqual(STATE);
  expect(native.calls).toEqual([['plugin:ultronlive|start', { orb: true, word: false }]]);
  native.fail = 'Ich darf das Mikrofon nicht benutzen.';
  expect(await liveStart({ orb: true, word: true }).catch(errorText)).toBe('Ich darf das Mikrofon nicht benutzen.');
});

it('sends only what changes', async () => {
  await liveSet({ look: 'think' });
  await liveSet({ word: false });
  await liveAwake(true);
  expect(native.calls).toEqual([
    ['plugin:ultronlive|set', { look: 'think' }],
    ['plugin:ultronlive|set', { word: false }],
    ['plugin:ultronlive|awake', { on: true }],
  ]);
});

it('tells what woke it', async () => {
  native.answer = { by: 'orb' };
  expect(await liveWoken()).toBe('orb');
  native.fail = 'gone';
  await expect(liveWoken()).rejects.toBeTruthy();
});

it('calls the plugin’s commands by their names', async () => {
  for (const f of [liveStop, liveReady, liveBusy, liveAllowOrb, liveFront]) await f();
  expect(native.calls.flat()).toEqual(['stop', 'ready', 'busy', 'allowOrb', 'front'].map((c) => `plugin:ultronlive|${c}`));
});
