import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, Channel: class {}, invoke: async () => ({}) }));
vi.mock('../PhoneVision', () => ({ CAM_CSS: '', openCam: vi.fn() }));
import type { School } from '../../lib/school/school';
import { Account, DayCard, firstDay, SignIn } from './SchoolPage';

const l = (date: string, from: string, to: string, name: string, more = {}) => ({ date, from, to, subject: name[0], name, room: 'A1', kind: 'normal' as const, info: '', ...more });
const s: School = {
  at: 1, exams: [], homework: [], notes: [],
  lessons: [l('2027-01-07', '08:00', '08:45', 'Mathematik'), l('2027-01-07', '08:45', '09:30', 'Mathematik'), l('2027-01-07', '09:50', '10:35', 'Chemie', { kind: 'cancelled', info: '<b>krank</b>' }), l('2027-01-11', '08:00', '08:45', 'Kunst')],
};
const at = (day: string, time: string) => new Date(`${day}T${time}`);
const none = vi.fn();

it('starts with today, or the next day with school when today is over', () => {
  expect(firstDay('', s, at('2027-01-07', '09:00'))).toBe('2027-01-07');
  expect(firstDay('', s, at('2027-01-07', '09:40'))).toBe('2027-01-11');
  expect(firstDay('', s, at('2027-01-11', '12:00'))).toBe('2027-01-11');
  expect(firstDay('2027-01-08', s, at('2027-01-07', '09:00'))).toBe('2027-01-08');
  expect(firstDay('unsinn', null, at('2027-01-07', '09:00'))).toBe('2027-01-07');
});

it('shows a day: doubles as one, what falls out in words too, and the school\'s text as text', () => {
  const html = renderToStaticMarkup(<DayCard s={s} date="2027-01-07" now={at('2027-01-07', '09:00')} onDay={none} />);
  expect(html.match(/Mathematik/g)).toHaveLength(1);
  expect(html).toMatch(/<time>8:00<small>9:30<\/small><\/time>.*Jetzt · Raum A1/);
  expect(html).toMatch(/<s>Chemie<\/s>.*&lt;b&gt;krank.*Fällt aus/);
  expect(html).toMatch(/disabled="" aria-label="Tag davor"/);
  expect(renderToStaticMarkup(<DayCard s={s} date="2027-01-09" now={at('2027-01-07', '09:00')} onDay={none} />)).toContain('Keine Schule.');
});

it('begins with the search for your school; the code is the other way', () => {
  const html = renderToStaticMarkup(<SignIn busy="" problem="" onSearch={async () => []} onSignIn={none} onCode={none} onScan={none} />);
  expect(html.indexOf('Schule suchen')).toBeLessThan(html.indexOf('QR-Code'));
  expect(html).toContain('<details');
  expect(html).not.toContain('<details open');
});

it('says how the account stands, and asks before it signs out', () => {
  const u = { signedIn: true, school: 'Tolle Schule', user: 'max', keeps: 'secret' as const, at: 0, error: '', again: false, minutes: 60, notes: true };
  const html = (more = {}) => renderToStaticMarkup(<Account u={{ ...u, ...more }} busy="" problem="" now={new Date()} onSync={none} onEvery={none} onNotes={none} onSignOut={none} />);
  expect(html()).toMatch(/Tolle Schule.*Angemeldet als max.*Noch nichts geholt.*Jetzt abgleichen.*Abmelden/s);
  expect(html()).not.toMatch(/Benachrichtigungen erlauben|Passwort/);
  expect(html({ notes: false })).toContain('Benachrichtigungen erlauben');
  expect(html({ keeps: 'password' })).toContain('liegt dein Passwort verschlüsselt');
  expect(html({ error: 'Kein Netz.' })).toContain('role="alert">Kein Netz.');
});
