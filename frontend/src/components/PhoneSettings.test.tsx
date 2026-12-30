import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ Channel: class {}, invoke: async () => ({ state: 'none', done: 0 }) }));
vi.mock('./PhoneVision', () => ({ CAM_CSS: '', openCam: vi.fn() }));
import { loadLink } from '../lib/phone';
import { pageBefore, PhoneSettings, WhatsNew, type SettingsPage } from './PhoneSettings';
import { APP_VERSION, NOTES } from '../lib/releaseNotes';

type Props = Parameters<typeof PhoneSettings>[0];
const settings: Props['settings'] = {
  accent: 'ultron', ears: 'browser', lang: 'en-IN', engine: 'ultron', browserVoice: '', kokoroVoice: 'bf_emma', pitch: 1, volume: 1, earsOffline: false, mind: 'auto', rate: 1, model: 'ultron-free',
  replyStyle: 'short', botName: '', tone: 'calm', voiceName: '', callMe: 'sir', creator: '', autoListen: false, wakeWord: true, screenOn: false, pilotMin: 5, sensitivity: 3, pauseMs: 1600, bargeIn: true, look: 'orb', orb: 'neural',
};
const color = (label: string) => ({ label, c: '#f00' });
const html = (page: SettingsPage, more: Partial<Props> = {}) =>
  renderToStaticMarkup(
    <PhoneSettings page={page} onPage={vi.fn()} settings={settings} update={vi.fn()} onHand={vi.fn()} onExtra={vi.fn()} onTry={vi.fn()} onReset={vi.fn()} onLook={vi.fn()}
      accents={{ ultron: color('Ultron-Rot'), neon: color('Neon'), arc: color('Arc'), crimson: color('Crimson'), gold: color('Gold'), emerald: color('Emerald'), violet: color('Violett') }}
      pcVoices={[['bm_george', 'George'], ['bf_emma', 'Emma']]} phoneVoices={[]} live={null} onLive={vi.fn()} refreshLive={vi.fn()} link={loadLink()} linked={false} onLink={vi.fn()} onSave={vi.fn()}
      onScan={vi.fn()} onForget={vi.fn()} adhd={null} onAdhd={vi.fn()}
      {...more} />,
  ).replace(/<style>.*?<\/style>/gs, '');

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
});

it('shows what runs in the background and what is missing', () => {
  const live = { on: true, wanted: true, mic: true, notes: true, overlay: false, word: true, wordOn: true, orb: true, locked: false };
  const page = html('live', { live });
  for (const t of ['Ultron läuft', 'Auf „Ultron“ hören', 'Schwebende Kugel', 'einblenden“ erlauben', 'Bildschirm anlassen', '30 Min.', 'Nicht eingeschränkt']) expect(page).toContain(t);
  expect(html('live', { live: { ...live, overlay: true } })).not.toContain('einblenden“ erlauben');
  expect(html('live', { live: { ...live, word: false } })).toContain('gerade nicht');
});

it('lists every topic with its value now, About and help last', () => {
  const menu = html('menu');
  const names = [...menu.matchAll(/<b>(.*?)<\/b>/g)].map((m) => m[1]);
  expect(names).toEqual(['KI und Schlüssel', 'Pilot', 'Hintergrund', 'Dein PC', 'Charakter', 'Stimme und Sprache', 'Gespräch', 'Aussehen', 'Meine Handschrift', 'Alltag und Extras', 'Info und Hilfe']);
  for (const now of ['Kostenlosen Schlüssel hinzufügen', 'Weiblich, Englisch (Indien)', 'Kurze Antworten, nennt dich sir', 'Neuronale Kugel, Ultron-Rot', `Version ${APP_VERSION}`]) expect(menu).toContain(now);
});

it('has a page for who he is', () => {
  const who = html('who');
  for (const part of ['Name', 'Butler', 'Witzig', 'Weiblich', 'Farbe', 'Sei witziger']) expect(who).toContain(part);
});

it('never offers updates or problem reports of the original project', () => {
  for (const page of ['menu', 'about', 'notes'] as const) expect(html(page)).not.toMatch(/Check for updates|Report a problem/);
});

it('keeps every setting reachable', () => {
  const linked = { linked: true, adhd: false };
  const on: [SettingsPage, string[], Partial<Props>?][] = [
    ['ai', ['OpenRouter', 'NVIDIA', 'Google', 'Claude', 'OpenAI', 'Gemma auf dem Tablet', 'Andere KI']],
    ['gemma', ['Herunterladen (2,5 GB']],
    ['other', ['API-Schlüssel', 'Modell', 'API-Adresse']],
    ['pc', ['Allein', 'Mit meinem PC']],
    ['pc', ['Dein PC antwortet mit'], linked],
    ['voice', ['Eigene Ohren', 'Herunterladen (670 MB', 'Sprache, die du sprichst', 'Männlich', 'Weiblich', 'Sprechtempo', 'Tonhöhe', 'Lautstärke der Stimme', 'Probe hören', 'Nur auf dem Tablet zuhören', 'Erst auf „Ultron“ hören']],
    ['voice', ['Stimme kommt von', 'Emma'], linked],
    ['talk', ['Nachdenken', 'Antworten', 'Ultron nennt dich']],
    ['talk', ['ADHS-Modus'], linked],
    ['look', ['Neuronale Kugel', 'Netz-Kugel', 'Figur', 'aria-label="Violett"']],
    ['pilot', ['Pilot tippt in anderen Apps', 'Noch keine KI']],
    ['about', ['Neue Version holen', 'Was ist neu', 'Was du sagen kannst', 'Datenschutz', 'Quellcode', 'Originalprojekt', 'Danke an', '@mrashwathama auf Instagram', 'Offene Projekte', 'Einstellungen zurücksetzen']],
    ['notes', NOTES.map((n) => `Version ${n.version}`)],
  ];
  for (const [page, texts, more] of on) for (const t of texts) expect(html(page, more), page).toContain(t);
  expect(html('talk')).not.toContain('ADHS');
});

it('goes back one page at a time', () => {
  expect(pageBefore('notes')).toBe('about');
  expect(pageBefore('gemma')).toBe('ai');
  expect(pageBefore('look')).toBe('menu');
  expect(pageBefore('menu')).toBeNull();
});

it('tells what is new after an update', () => {
  const card = renderToStaticMarkup(<WhatsNew notes={NOTES[0]} onClose={vi.fn()} />);
  expect(card).toContain(`Neu in ${NOTES[0].version}`);
  for (const [name] of NOTES[0].items) expect(card).toContain(name);
});
