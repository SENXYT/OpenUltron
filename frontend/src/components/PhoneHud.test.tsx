import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../lib/phone', async (real) => ({ ...(await real<object>()), onNativePhone: () => true }));
import { counted } from '../lib/limits';
import { PhoneHud } from './PhoneHud';

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

const nothing = () => undefined;
const hud = (more: object = {}) =>
  renderToStaticMarkup(
    <PhoneHud
      linked={false} chats={{ open: 'main', clearedAt: 0, list: [{ id: 'main', title: 'Hauptchat', lines: [] }] }}
      onChat={nothing} onNewChat={nothing} onRenameChat={nothing} onDeleteChat={nothing} onPrivateChat={nothing}
      phase="idle" by="" local={false} log={[]} heard="" callMe="Sam" look="orb" waking={false} vision={false} pilot={false} confirm={false}
      onPilot={nothing} draft="" orb={null} activity={null} pc={null} sheet={null} onSheet={nothing} onLook={nothing} onVision={nothing}
      onSettings={nothing} onBrains={nothing} onCore={nothing} onDraft={nothing} onAsk={nothing}
      {...more}
    />,
  );

it('shows the chat beside the core, in German', () => {
  const page = hud({ log: [{ role: 'user', text: 'Hallo' }, { role: 'ultron', text: 'Hallo Sam.', meta: 'Google' }] });
  expect(page).toMatch(/Hallo Sam\..*<small>Google<\/small>/s);
  expect(page).toContain('Frag Ultron');
});

it('says which AI answers and how much each was asked today', () => {
  counted('Groq');
  counted('Google', 3);
  expect(hud({ by: 'Google' })).toContain('Google antwortet · heute: Google 3, Groq 1');
});

it('a private chat says that nobody online answers', () => {
  const chats = { open: 'x', clearedAt: 0, list: [{ id: 'x', title: 'Privat', lines: [], private: true }] };
  expect(hud({ chats })).toContain('Nur Gemma antwortet');
  expect(hud()).not.toContain('Nur Gemma antwortet');
});

it('asks before a reply is sent', () => {
  expect(hud({ confirm: true })).toMatch(/Senden.*Nicht senden/s);
});
