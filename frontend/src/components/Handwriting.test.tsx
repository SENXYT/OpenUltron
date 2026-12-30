import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: vi.fn() }));
vi.mock('./PhoneHud', () => ({ useBack: () => undefined }));
import { hueColor, Lacking, readSettings } from './Handwriting';

it('takes only settings it knows', () => {
  const usual = readSettings(null);
  expect(usual).toMatchObject({ paper: 'lined', ink: 'blue', cursive: false, as: 'pdf' });
  for (const bad of ['', 'null', '7', '{', '{"paper":"x","ink":"constructor","size":900,"pen":"1","lively":null,"cursive":1,"as":4}']) expect(readSettings(bad)).toEqual(usual);
  const mine = { ...usual, paper: 'squared', ink: 'own', hue: 12, size: 14, cursive: true, as: 'png', words: 1.3, letters: 0.6, slant: -0.2, lines: 1.4 };
  expect(readSettings(JSON.stringify(mine))).toEqual(mine);
});

it('keeps settings saved before there was spacing and slant', () => {
  const old = { paper: 'squared', ink: 'red', hue: 12, size: 14, pen: 0.7, lively: 0.8, cursive: true, as: 'png' };
  expect(readSettings(JSON.stringify(old))).toEqual({ ...old, words: 1, letters: 1, slant: 0, lines: 1 });
  expect(readSettings('{"words":9,"letters":0,"slant":"1","lines":null}')).toEqual(readSettings(null));
});

it('makes a dark ink of any hue', () => {
  for (let h = 0; h < 360; h += 15) expect(hueColor(h)).toMatch(/^#[0-9a-f]{6}$/);
  expect(hueColor(0)).toBe('#941a1a');
});

it('names what is missing and offers to write it', () => {
  const html = renderToStaticMarkup(<Lacking out={{ missing: ['Q'], replaced: [['Ä', 'a mit Punkten'], ['é', 'e']], unknown: ['🙂'] }} onWrite={vi.fn()} />);
  expect(html).toContain('Diese Zeichen fehlen noch: <b>Q</b>');
  expect(html).toContain('<b>Ä</b> durch a mit Punkten');
  expect(html).toContain('2 Zeichen schreiben'); // é can't be written on its own page
  expect(html).toContain('<b>🙂</b>');
  expect(renderToStaticMarkup(<Lacking out={{ missing: [], replaced: [], unknown: [] }} onWrite={vi.fn()} />)).toBe('');
});

it('never talks to a network or an AI', () => {
  const code = Object.values(import.meta.glob(['../lib/hand/*.{ts,tsx}', '!../lib/hand/*.test.ts', './Handwriting.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>);
  expect(code.length).toBeGreaterThan(7);
  for (const c of code) expect(c).not.toMatch(/\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|https?:|lib\/(brain|api|analytics)|\.\/(brain|api|analytics)/);
});
