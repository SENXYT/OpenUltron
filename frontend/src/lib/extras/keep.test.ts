import { beforeEach, expect, it, vi } from 'vitest';
import { shelf } from './keep';

type Row = { id: string; text: string; edited?: number };
/** Two devices, each with a storage of its own. */
const devices = [new Map<string, string>(), new Map<string, string>()];
let on = 0;
const list = shelf<Row>('list', (r) => typeof r.text === 'string');
const at = <T,>(device: number, f: () => T): T => ((on = device), f());
beforeEach(() => {
  devices.forEach((d) => d.clear());
  vi.stubGlobal('localStorage', { getItem: (k: string) => devices[on].get(k) ?? null, setItem: (k: string, v: string) => devices[on].set(k, v), removeItem: (k: string) => devices[on].delete(k) });
});
const both = () => {
  const a = at(0, list.rows), b = at(1, list.rows);
  at(1, () => list.merge(a, 5000));
  at(0, () => list.merge(b, 5000));
};
const texts = (d: number) => at(d, () => list.read().map((r) => r.text).sort());

it('brings two lists together: new, changed and deleted', () => {
  at(0, () => list.save([{ id: '1', text: 'a' }, { id: '2', text: 'b' }], 1000));
  at(1, () => list.save([{ id: '3', text: 'c' }], 1000));
  both();
  expect(texts(0)).toEqual(['a', 'b', 'c']);
  expect(texts(1)).toEqual(['a', 'b', 'c']);
  at(0, () => list.save(list.read().filter((r) => r.id !== '1'), 2000));
  at(1, () => list.save(list.read().map((r) => (r.id === '2' ? { ...r, text: 'B' } : r)), 3000));
  both();
  expect(texts(0)).toEqual(['B', 'c']);
  expect(texts(1)).toEqual(['B', 'c']);
  expect(at(0, () => list.merge(at(1, list.rows)))).toBe(false); // nothing left to do
});

it('the newer word wins, whoever says it first', () => {
  at(0, () => list.save([{ id: '1', text: 'a' }], 1000));
  both();
  at(0, () => list.save([], 2000));
  at(1, () => list.save([{ id: '1', text: 'still needed' }], 3000));
  both();
  expect([texts(0), texts(1)]).toEqual([['still needed'], ['still needed']]);
});

it('does not touch what did not change, and reads the list from before', () => {
  devices[0].set('list', JSON.stringify([{ id: '1', text: 'old' }, { id: '2' }, null]));
  on = 0;
  list.save([...list.read(), { id: '3', text: 'new' }], 1000);
  expect(list.rows()).toEqual([{ id: '1', text: 'old' }, { id: '3', text: 'new', edited: 1000 }]);
  list.save([], 2000);
  expect(list.rows()).toHaveLength(2);
  list.save([{ id: '4', text: 'x' }], 2000 + 121 * 24 * 3_600_000);
  expect(list.rows()).toHaveLength(1); // the marks don't stay forever
});
