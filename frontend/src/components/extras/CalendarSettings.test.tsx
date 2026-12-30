import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { CalendarChoice } from './CalendarSettings';

vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: vi.fn() }));
vi.mock('../PhoneSettings', () => ({ Card: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

const list = [{ id: '1', name: 'Privat', account: 'a@x', primary: false }, { id: '2', name: 'Arbeit', account: 'b@x', primary: true }];
const html = (state: 'ask' | 'ready' | 'none', chosen = '', from = list, denied = false) =>
  renderToStaticMarkup(<CalendarChoice state={state} list={from} chosen={chosen} denied={denied} onAllow={() => undefined} onPick={() => undefined} />);
const checked = (s: string) => s.split('<label').slice(1).map((l) => l.includes('checked'));

it('offers to allow it, and says where when you said no', () => {
  expect(html('ask')).toContain('Kalender erlauben');
  expect(html('ask')).not.toContain('Android-Einstellungen');
  expect(html('ask', '', list, true)).toContain('Android-Einstellungen');
});
it('marks the calendar new appointments go to', () => {
  expect(checked(html('ready'))).toEqual([false, true]);
  expect(checked(html('ready', '1'))).toEqual([true, false]);
  expect(checked(html('ready', '9'))).toEqual([false, true]);
  expect(html('ready', '', [])).toContain('keinen Kalender');
});
it('shows nothing where there is no calendar', () => expect(html('none')).toBe(''));
