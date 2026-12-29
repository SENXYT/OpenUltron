import { beforeEach, expect, it, vi } from 'vitest';
import { NOTES, notesSeen, unseenNotes } from './releaseNotes';

// A glob, not an import: the Docker image builds the page without the android folder.
const [version] = Object.values(import.meta.glob<string>('../../../android/src-tauri/tauri.conf.json', { eager: true, import: 'version' }));

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
});

it('has notes for the version being built, newest first', () => {
  expect(NOTES[0].version).toBe(version);
});

it('shows what is new once after an update', () => {
  store.set('ultron.setup', '1');
  expect(unseenNotes('2.2.0-test')?.version).toBe('2.2.0');
  expect(unseenNotes('2.2.0')?.version).toBe('2.2.0'); // not closed yet
  notesSeen('2.2.0-test');
  expect(unseenNotes('2.2.0')).toBeNull();
  expect(unseenNotes('2.1.0')?.version).toBe('2.1.0');
});

it('stays quiet on a first install, without a version, or without notes', () => {
  expect(unseenNotes('')).toBeNull();
  expect(unseenNotes('2.2.0')).toBeNull();
  store.set('ultron.settings', '{}');
  expect(unseenNotes('2.2.0')).toBeNull(); // the first install counts as seen
  expect(unseenNotes('9.9.9')).toBeNull();
});
