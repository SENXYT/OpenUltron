import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { PilotSheet } from './PhoneHud';
import { SupportBill, WAYS } from './SupportBill';

afterEach(() => vi.restoreAllMocks());

const banner = (timeZone: string) => {
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone } as Intl.ResolvedDateTimeFormatOptions);
  return renderToStaticMarkup(<SupportBill onClose={() => undefined}>{null}</SupportBill>);
};

it('asks for a chai in India and a coffee abroad, and never names an amount', () => {
  expect(banner('Asia/Kolkata')).toContain('<b>chai</b>');
  expect(banner('America/New_York')).toContain('<b>coffee</b>');
  expect(WAYS.usdt.treats).not.toContain('chai');
  for (const zone of ['Asia/Kolkata', 'America/New_York']) expect(banner(zone)).not.toMatch(/[₹$]|amount/);
});

it('Pilot says what it does before it starts, without asking for money', () => {
  const pilot = (state: 'off' | 'ready', away = '') =>
    renderToStaticMarkup(<PilotSheet state={state} away={away} onClose={() => undefined} onStart={() => undefined} onRun={() => undefined} />);
  expect(pilot('ready')).toMatch(/Passwörter.*Pilot starten/s);
  expect(pilot('ready')).not.toMatch(/premium|support\//);
  expect(pilot('off')).toContain('Android-Einstellungen öffnen');
  // Nobody can steer: it says so, and there is no button that would only fail.
  expect(pilot('ready', 'Pilot geht gerade nicht.')).toMatch(/Pilot geht gerade nicht/);
  expect(pilot('ready', 'Pilot geht gerade nicht.')).not.toContain('Pilot starten');
});
