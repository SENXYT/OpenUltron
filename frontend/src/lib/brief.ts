/**
 * The morning brief on the phone, without the PC and without an AI: the day, the weather, three
 * headlines, and the battery when it is low. Each part that can't be had is left out and named.
 */
import { invoke } from '@tauri-apps/api/core';
import { forecast, lookup, readNews, SKY } from './skills';

const LOW = 30; // percent of battery worth mentioning before you leave
const WET = 50; // percent chance of rain worth an umbrella
export const CITY_KEY = 'ultron.phone.city'; // where forecast (skills.ts) keeps it
const PREFS = 'ultron.phone.brief';

/** What the briefing has, and whether "Guten Morgen" starts it (Settings). */
export type BriefPrefs = { events: boolean; tasks: boolean; weather: boolean; news: boolean; hello: boolean };
export function briefPrefs(): BriefPrefs {
  const all = { events: true, tasks: true, weather: true, news: true, hello: false };
  try {
    return { ...all, ...JSON.parse(localStorage.getItem(PREFS) || '{}') };
  } catch {
    return all;
  }
}
export function setBriefPrefs(p: BriefPrefs): void {
  try {
    localStorage.setItem(PREFS, JSON.stringify(p));
  } catch {
    // no room: it stays as it was
  }
}

async function sky(city: string, signal: AbortSignal): Promise<string> {
  const found = await forecast(city, signal);
  if (found === '') return 'Für das Wetter sag einmal „Morgenbriefing für“ und deine Stadt.';
  if (!found) return `Ich habe ${city ? `keinen Ort namens ${city}` : 'diesen Ort nicht'} gefunden.`;
  const { at, c, d } = found, n = Math.round, rain = d.precipitation_probability_max[0];
  return (
    `In ${at.name} sind es ${n(c.temperature_2m)} Grad, ${SKY[c.weather_code] ?? 'wechselhaft'}. ` +
    `Heute: ${SKY[d.weather_code[0]] ?? 'wechselhaft'}, ${n(d.temperature_2m_min[0])} bis ${n(d.temperature_2m_max[0])} Grad` +
    (rain >= WET ? `, ${rain} Prozent Regenrisiko, nimm einen Schirm mit.` : '.')
  );
}

async function headlines(): Promise<string> {
  // "Title - Paper (28 Dec 2026)": only the title is worth hearing.
  const titles = readNews(await lookup('news', '')).slice(0, 3).map((x) => x.replace(/ \(\d+ \w+ \d+\)$/, '').replace(/ - (?!.* - ).*$/, '').trim());
  if (!titles.length) throw new Error('no news');
  return `Aus den Nachrichten: ${titles.map((x) => (/[.!?]$/.test(x) ? x : `${x}.`)).join(' ')}`;
}

async function battery(): Promise<string> {
  const said = (await invoke<{ said?: string }>('plugin:ultroncommand|run', { action: 'battery' })).said ?? '';
  // CommandPlugin.kt says "Dein Akku ist bei 27 Prozent.", with "und lädt" while charging.
  return Number(said.match(/(\d+) Prozent/)?.[1] ?? 100) < LOW && !/und lädt/.test(said) ? said : '';
}

/**
 * What Ultron says. *city* is remembered for the next time; empty means the last one. *yours*: today's appointments and
 * tasks (extras/morning.ts). Only that path gives them: what this returns elsewhere may reach an online voice or AI. Never throws.
 */
export async function brief(city: string, yours: string[] = []): Promise<string> {
  const now = new Date(), h = now.getHours(), soon = AbortSignal.timeout(12_000);
  const late = new Promise<never>((_, no) => soon.addEventListener('abort', () => no(new Error('too slow'))));
  const got = async (part: Promise<string>) => Promise.race([part, late]).catch(() => null);
  const want = briefPrefs();
  const [weather, news, power] = await Promise.all([want.weather ? got(sky(city, soon)) : '', want.news ? got(headlines()) : '', got(battery())]);
  const missing = [weather === null && 'das Wetter', news === null && 'die Nachrichten'].filter(Boolean);
  return [
    `Guten ${h >= 4 && h < 12 ? 'Morgen' : h >= 12 && h < 17 ? 'Tag' : 'Abend'}.`,
    `Heute ist ${now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}.`,
    ...yours,
    weather,
    news,
    power,
    missing.length === 2 ? 'Für Wetter und Nachrichten habe ich das Internet nicht erreicht.' : missing.length ? `Ich konnte ${missing[0]} nicht abrufen.` : '',
  ].filter(Boolean).join(' ');
}
