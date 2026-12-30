import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ charging: false, battery: 80, news: '' as string | null, ran: [] as string[] }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (_: string, c: { action?: string; kind?: string }) => {
    phone.ran.push(c.action ?? c.kind ?? '');
    if (c.kind === 'news') {
      if (phone.news === null) throw new Error('offline');
      return { page: phone.news };
    }
    return { said: c.action === 'battery' ? `Dein Akku ist bei ${phone.battery} Prozent${phone.charging ? ' und lädt' : ''}.` : `${c.action}.` };
  },
}));

import { brief as morning } from './brief';
import { parseCommand, runCommand } from './commands';
import { routineCommand } from './routines';

const item = (title: string) => `<item><title>${title}</title><pubDate>Mon, 28 Dec 2026 01:00:00 GMT</pubDate></item>`;
const place = { name: 'Pune', admin1: 'Maharashtra', country: 'India', latitude: 18.5, longitude: 73.9 };
let kept: Map<string, string>, rain: number, places: object[] | undefined, online: boolean;
beforeEach(() => {
  kept = new Map([['ultron.phone.city', 'Pune']]);
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
  vi.stubGlobal('fetch', async (url: string) => {
    if (!online) throw new Error('offline');
    return {
      json: async () =>
        url.includes('geocoding')
          ? { results: places }
          : {
              current: { temperature_2m: 18.4, apparent_temperature: 17.9, relative_humidity_2m: 50, weather_code: 0, wind_speed_10m: 5 },
              daily: { temperature_2m_max: [29.6, 30, 31], temperature_2m_min: [14.2, 15, 16], precipitation_probability_max: [rain, 0, 0], weather_code: [2, 0, 0] },
            },
    };
  });
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 7, 5), toFake: ['Date'] });
  [phone.battery, phone.news, phone.ran] = [80, [item('Metro line opens - The Paper'), item('Rain ends early! - Ten-Minute Daily'), item('Team wins final - Sport'), item('Fourth story - X')].join(''), []];
  [rain, places, online] = [10, [place], true];
  phone.charging = false;
});
afterEach(() => vi.useRealTimers());
const brief = async (text = 'morning brief') => runCommand(parseCommand(text)!);

it.each(['morning brief', 'Ultron, give me my morning brief please', 'brief me', 'daily briefing', "what's my morning brief?", 'read me the daily brief'])('knows "%s"', (text) =>
  expect(parseCommand(text)).toEqual({ action: 'brief', text: '' }),
);

it('takes a city', () => {
  expect(parseCommand('morning brief for New Delhi')).toEqual({ action: 'brief', text: 'New Delhi' });
  expect(parseCommand('give me the morning brief in São Paulo')).toEqual({ action: 'brief', text: 'São Paulo' });
});

it.each(['brief me on the history of Rome', 'write a morning brief for my team', 'morning brief in two sentences', 'morning brief in Hindi', 'what is a brief', 'good morning'])('leaves "%s" to the AI', (text) => expect(parseCommand(text)).toBeNull());

it('lets a linked PC give its own brief, with mail and calendar', () => {
  expect(parseCommand('morning brief', true)).toBeNull();
  expect(parseCommand('morning brief on my phone', true)).toEqual({ action: 'brief', text: '' });
});

it('says the day, the weather and three headlines, without the papers’ names', async () => {
  expect(await brief()).toBe(
    'Guten Morgen. Heute ist Montag, 28. Dezember. In Pune sind es 18 Grad, klar. Heute: teils bewölkt, 14 bis 30 Grad. Aus den Nachrichten: Metro line opens. Rain ends early! Team wins final.',
  );
});

it('greets by the clock', async () => {
  vi.setSystemTime(new Date(2026, 11, 28, 13, 0));
  expect(await brief()).toMatch(/^Guten Tag\./);
  vi.setSystemTime(new Date(2026, 11, 28, 20, 0));
  expect(await brief()).toMatch(/^Guten Abend\./);
});

it('mentions rain and the battery only when they matter', async () => {
  expect(await brief()).not.toMatch(/Regenrisiko|Akku/);
  [rain, phone.battery] = [70, 15];
  expect(await brief()).toMatch(/70 Prozent Regenrisiko, nimm einen Schirm mit\..*Dein Akku ist bei 15 Prozent\./);
  phone.charging = true;
  expect(await brief()).not.toContain('Akku');
});

it('keeps the city you name for the next time', async () => {
  kept.clear();
  expect(await brief()).toContain('Für das Wetter sag einmal „Morgenbriefing für“ und deine Stadt.');
  expect(await brief('morning brief for Pune')).toContain('In Pune sind es 18 Grad');
  expect(await brief()).toContain('In Pune sind es 18 Grad');
});

it('does not keep a city that does not exist', async () => {
  places = undefined;
  expect(await brief('morning brief for Xyzzy')).toContain('Ich habe keinen Ort namens Xyzzy gefunden.');
  expect(kept.get('ultron.phone.city')).toBe('Pune');
});

it('still gives what it could get', async () => {
  phone.news = null;
  expect(await brief()).toMatch(/In Pune sind es 18 Grad.*Ich konnte die Nachrichten nicht abrufen\.$/);
  online = false;
  expect(await brief()).toBe('Guten Morgen. Heute ist Montag, 28. Dezember. Für Wetter und Nachrichten habe ich das Internet nicht erreicht.');
});

it('leaves out what you switched off, and puts your own things before the weather', async () => {
  kept.set('ultron.phone.brief', JSON.stringify({ weather: false }));
  expect(await brief()).toMatch(/Dezember\. Aus den Nachrichten/);
  kept.set('ultron.phone.brief', JSON.stringify({ news: false }));
  expect(await brief()).toMatch(/In Pune.*Grad\.$/);
  expect(await brief()).not.toContain('Nachrichten');
  expect(phone.ran.filter((x) => x === 'news')).toHaveLength(1);
  kept.set('ultron.phone.brief', 'kaputt');
  expect(await morning('', ['Termine.', 'Aufgaben.'])).toMatch(/Dezember\. Termine\. Aufgaben\. In Pune.*Aus den Nachrichten/);
});

it('is a step in a routine, with the app opened last', async () => {
  expect(await routineCommand('when I wake up, open Spotify, volume 30 and morning brief')).toBe('Gespeichert. „good morning“ macht Folgendes: volume 30, morning brief und open Spotify.');
  expect(await routineCommand('Good morning, Ultron')).toMatch(/^volume\. Guten Morgen\. Heute ist Montag.*open\.$/);
});
