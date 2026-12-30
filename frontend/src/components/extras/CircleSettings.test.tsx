import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, Channel: class {}, invoke: async () => ({ state: 'ready' }) }));
vi.mock('../PhoneVision', () => ({ CAM_CSS: '', openCam: vi.fn() }));
import { CircleCard, CircleSettings } from './CircleSettings';

const html = (pilot: 'old' | 'off' | 'ready', problem = '') => renderToStaticMarkup(<CircleCard pilot={pilot} problem={problem} onTry={vi.fn()} />);

it('says how to start it and lets you try', () => {
  expect(renderToStaticMarkup(<CircleSettings />)).toMatch(/Sag „Stift-Kreis“.*Kugel.*Kachel.*Jetzt ausprobieren/s);
});
it('leads to the switch while Pilot is off, instead of a button that cannot work', () => {
  expect(html('off')).toContain('Ultron Pilot einschalten');
  expect(html('off')).not.toContain('Jetzt ausprobieren');
  expect(html('ready')).not.toContain('einschalten');
});
it('is honest about an old Android and about what went wrong', () => {
  expect(html('old')).toContain('Android 11');
  expect(html('old')).not.toContain('Jetzt ausprobieren');
  expect(html('ready', 'Diese App erlaubt kein Bild.')).toContain('role="alert">Diese App erlaubt kein Bild.');
});
