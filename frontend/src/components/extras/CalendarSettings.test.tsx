import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { CalendarChoice } from './CalendarSettings';

vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: vi.fn() }));

const html = (state: 'ask' | 'ready' | 'none', denied = false) => renderToStaticMarkup(<CalendarChoice state={state} denied={denied} onAllow={() => undefined} />);

it('offers to allow it, and says where when you said no', () => {
  expect(html('ask')).toContain('Kalender erlauben');
  expect(html('ask')).not.toContain('Android-Einstellungen');
  expect(html('ask', true)).toContain('Android-Einstellungen');
});
it('only reads the Android calendar once allowed', () => {
  expect(html('ready')).toContain('ändert dort nichts');
  expect(html('ready')).not.toContain('<button');
});
it('shows nothing where there is no calendar', () => expect(html('none')).toBe(''));
