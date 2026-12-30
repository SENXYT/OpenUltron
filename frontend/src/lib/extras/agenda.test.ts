import { beforeEach, expect, it, vi } from 'vitest';
import { entryOf, formOf, blank, lanes } from '../../components/extras/CalendarPage';
import { byDue, overdue } from '../../components/extras/TasksPage';
import { agenda, changeEntry, type Entry, type Item } from './agenda';

vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: vi.fn() }));
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
});

const series: Entry = { id: 'a', title: 'Training', start: '2027-01-04T18:00', end: '2027-01-04T19:00', repeat: { every: 'week', step: 1 }, warn: [30] };

it('gives an entry back as it was when the form is not touched', () => {
  for (const e of [series, { id: 'b', title: 'Ferien', start: '2027-04-01', end: '2027-04-10' }, { id: 'c', title: 'Nacht', start: '2027-01-01T22:00', end: '2027-01-02T01:00' }] as Entry[]) {
    const got = entryOf(formOf(e, e.start.slice(0, 10)), e);
    expect(got).toMatchObject({ title: e.title, start: e.start, end: e.end });
  }
});
it('says what is wrong with a form', () => {
  const f = { ...blank(new Date('2027-01-04T00:00'), 9), title: 'X' };
  expect(entryOf(f)).toMatchObject({ start: '2027-01-04T09:00', end: '2027-01-04T10:00', warn: [30] });
  expect(entryOf({ ...f, title: ' ' })).toContain('Namen');
  expect(entryOf({ ...f, date: '' })).toContain('Datum');
  expect(entryOf({ ...f, from: '' })).toContain('Uhrzeit');
  expect(entryOf({ ...f, repeat: 'week1', until: '2027-01-01' })).toContain('vor dem Termin');
});
it('changes one time of a series, or all of them', () => {
  agenda.save([series]);
  const next = entryOf({ ...formOf(series, '2027-01-11'), from: '17:00', to: '18:00' }, series) as Omit<Entry, 'id'>;
  changeEntry('a', '2027-01-11', next, 'one');
  expect(agenda.read()).toMatchObject([{ id: 'a', skip: ['2027-01-11'] }, { start: '2027-01-11T17:00' }]);
  expect(agenda.read()[1].repeat).toBeUndefined();
  agenda.save([series]);
  changeEntry('a', '2027-01-11', next, 'all');
  expect(agenda.read()).toMatchObject([{ start: '2027-01-04T17:00', end: '2027-01-04T18:00', repeat: { every: 'week' } }]);
});
it('puts overlapping appointments side by side', () => {
  const item = (from: string, to: string) => ({ start: new Date(`2027-01-04T${from}`).getTime(), end: new Date(`2027-01-04T${to}`).getTime(), allDay: false }) as Item;
  expect(lanes([item('09:00', '11:00'), item('10:00', '12:00'), item('11:00', '12:00'), item('14:00', '14:10')], new Date('2027-01-04T00:00'), 7).map((b) => [b.lane, b.of, b.height]))
    .toEqual([[0, 2, 144], [1, 2, 144], [0, 2, 72], [0, 1, 48]]);
});
it('sorts tasks by date and knows what is overdue', () => {
  const now = new Date('2027-01-04T12:00');
  expect(['2027-01-03', '2027-01-04', '2027-01-04T11:00', '2027-01-04T13:00'].map((d) => overdue(d, now))).toEqual([true, false, true, false]);
  const t = (due?: string, at = 0) => ({ id: `${due}`, text: '', at, due });
  expect([t(undefined, 1), t('2027-02-01'), t('2027-01-01')].sort(byDue).map((x) => x.due)).toEqual(['2027-01-01', '2027-02-01', undefined]);
});

it('days left out of a series on two devices both stay out, and what was taken back stays in', () => {
  let store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  const a = store, b = new Map<string, string>();
  const share = () => { for (const [x, y] of [[a, b], [b, a]]) { store = x; const rows = agenda.rows(); store = y; agenda.merge(rows); } };
  const skips = () => [a, b].map((d) => ((store = d), agenda.read()[0].skip));
  agenda.save([{ id: 's', title: 'Training', start: '2027-01-04T18:00', repeat: { every: 'week', step: 1 } }], 10);
  share();
  store = a; agenda.save([{ ...agenda.read()[0], skip: ['2027-01-11'] }], 20);
  store = b; agenda.save([{ ...agenda.read()[0], skip: ['2027-01-18'] }], 30);
  share(); share();
  expect(skips()).toEqual([['2027-01-11', '2027-01-18'], ['2027-01-11', '2027-01-18']]);
  store = a; agenda.save([{ ...agenda.read()[0], skip: ['2027-01-18'] }], 40); // undone
  share(); share();
  expect(skips()).toEqual([['2027-01-18'], ['2027-01-18']]);
  const before = JSON.stringify([...a]);
  share();
  expect(JSON.stringify([...a])).toBe(before);
});
