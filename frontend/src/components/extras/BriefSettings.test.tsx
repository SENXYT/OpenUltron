import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { BriefCard } from './BriefSettings';

vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: vi.fn() }));
vi.mock('../PhoneSettings', () => ({
  Card: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Switch: ({ name, on }: { name: string; on: boolean }) => <label>{name}<input type="checkbox" readOnly checked={on} /></label>,
}));

const prefs = { events: true, tasks: false, weather: true, news: true, hello: false };
const html = (times = {}, note = '') =>
  renderToStaticMarkup(<BriefCard prefs={prefs} city="Köln" times={times} note={note} onPrefs={() => undefined} onCity={() => undefined} onTime={() => undefined} />);

it('shows every part, the city and the switches', () => {
  const page = html();
  for (const word of ['Termine', 'Aufgaben', 'Wetter', 'Nachrichten', 'Köln', 'Guten Morgen', 'Jeden Morgen', 'Jeden Abend']) expect(page).toContain(word);
  expect(page.match(/checked/g)).toHaveLength(3);
  expect(page).not.toContain('type="time"');
});
it('shows the time only when it is on, and says when Android did not allow it', () => {
  expect(html({ evening: '21:15' })).toContain('value="21:15"');
  expect(html({ evening: '21:15' }).match(/type="time"/g)).toHaveLength(1);
  expect(html({}, 'Android hat Benachrichtigungen nicht erlaubt.')).toContain('role="alert"');
});
