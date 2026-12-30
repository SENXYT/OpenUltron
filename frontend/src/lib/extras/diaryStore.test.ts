import { beforeEach, expect, it, vi } from 'vitest';

// Just enough IndexedDB: one store, and a transaction that completes or aborts.
let rows: Map<string, unknown>, full: boolean, broken: boolean;
const later = (f: () => void) => void queueMicrotask(f);
function fake() {
  return {
    open: () => {
      const ask: Record<string, any> = {};
      const db = {
        createObjectStore: () => undefined,
        transaction: () => {
          const t: Record<string, any> = { error: null };
          const req = (act: () => unknown) => {
            const r = { result: undefined as unknown, error: null };
            later(() => {
              if (full) return (t.error = new Error('QuotaExceededError')), t.onabort();
              r.result = act();
              t.oncomplete();
            });
            return r;
          };
          t.objectStore = () => ({
            getAll: () => req(() => [...rows.values()]),
            put: (e: { id: string }) => req(() => rows.set(e.id, e)),
            delete: (id: string) => req(() => rows.delete(id)),
            clear: () => req(() => rows.clear()),
          });
          return t;
        },
      };
      later(() => {
        if (broken) return (ask.error = new Error('broken')), ask.onerror();
        ask.result = db;
        ask.onupgradeneeded();
        ask.onsuccess();
      });
      return ask;
    },
  };
}
beforeEach(() => {
  [rows, full, broken] = [new Map(), false, false];
  vi.resetModules();
  vi.stubGlobal('indexedDB', fake());
});
const store = () => import('./diaryStore');

it('keeps entries, newest first, and skips rows that are none', async () => {
  const s = await store();
  await s.putEntry({ id: 'a', at: 1, text: 'eins' });
  await s.putEntry({ id: 'b', at: 2, text: 'zwei' });
  rows.set('x', { id: 'x' });
  expect((await s.loadEntries()).map((e) => e.id)).toEqual(['b', 'a']);
  await s.deleteEntry('b');
  expect((await s.loadEntries()).map((e) => e.id)).toEqual(['a']);
  await s.clearEntries();
  expect(await s.loadEntries()).toEqual([]);
});

it('says when it could not keep something, and tells the page only when it did', async () => {
  const s = await store();
  const told = vi.fn();
  const off = s.onDiary(told);
  full = true;
  await expect(s.putEntry({ id: 'a', at: 1, text: 'eins' })).rejects.toThrow('Quota');
  expect(told).not.toHaveBeenCalled();
  full = false;
  await s.putEntry({ id: 'a', at: 1, text: 'eins' });
  expect(told).toHaveBeenCalledTimes(1);
  off();
  await s.clearEntries();
  expect(told).toHaveBeenCalledTimes(1);
});

it('tries again after a database that would not open', async () => {
  const s = await store();
  broken = true;
  await expect(s.loadEntries()).rejects.toThrow('broken');
  broken = false;
  expect(await s.loadEntries()).toEqual([]);
});
