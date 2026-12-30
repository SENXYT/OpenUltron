import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const tablet = vi.hoisted(() => ({ gemma: 'none' }));
vi.mock('@tauri-apps/api/core', () => ({ Channel: class { onmessage = (_: unknown) => {}; }, invoke: async (c: string) => (c.endsWith('gemmastatus') ? { state: tablet.gemma } : undefined) }));
import { loadLink, saveLink } from '../phone';
import { askAi } from './ai';

type Body = { model: string; reasoning_effort?: string; messages: { content: string | { type: string; image_url?: { url: string } }[] }[] };
let bodies: Body[];
let status = 200;
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  bodies = [];
  status = 200;
  tablet.gemma = 'none';
  vi.stubGlobal('fetch', async (_: string, o: { body: string }) => {
    bodies.push(JSON.parse(o.body));
    return status === 200 ? new Response('data: {"choices":[{"delta":{"content":"ja"}}]}\n') : new Response('', { status });
  });
});
afterEach(() => vi.unstubAllGlobals());
const pictures = (b: Body) => (b.messages[0].content as { type: string; image_url?: { url: string } }[]).filter((c) => c.type === 'image_url').map((c) => c.image_url!.url);
const google = () => saveLink({ ...loadLink(), google: 'k' });
const ask = async (o: Parameters<typeof askAi>[1]) => {
  let why = '';
  return { text: await askAi('Frage', { ...o, failed: (w) => (why = w) }), why };
};

it('sends several pictures in one question, to the clever model first', async () => {
  google();
  expect(await ask({ image: ['data:1', 'data:2', 'data:3'], smart: true })).toEqual({ text: 'ja', why: '' });
  expect(bodies).toHaveLength(1);
  expect(pictures(bodies[0])).toEqual(['data:1', 'data:2', 'data:3']);
  expect(bodies[0]).toMatchObject({ model: 'gemini-3.8-flash', reasoning_effort: 'medium' });
});
it('asks about one picture as before', async () => {
  google();
  await ask({ image: 'data:1' });
  expect(pictures(bodies[0])).toEqual(['data:1']);
  expect(bodies[0].model).toBe('gemini-3.5-flash-lite');
});
it('never sends more than five at once', async () => {
  google();
  expect((await ask({ image: ['1', '2', '3', '4', '5', '6'] })).why).toContain('Mehr als 5 Bilder');
  expect(bodies).toHaveLength(0);
});
it('says what is missing when nobody can look at pictures', async () => {
  expect((await ask({ image: ['data:1'] })).why).toContain('kostenlosen Google-Schlüssel');
  tablet.gemma = 'ready';
  expect((await ask({ image: ['data:1', 'data:2'] })).why).toContain('kostenlosen Google-Schlüssel'); // Gemma would only see the first
  expect((await ask({ image: ['data:1', 'data:2'], own: true })).why).toContain('nur ein Bild auf einmal');
  tablet.gemma = 'none';
  expect((await ask({ own: true })).why).toContain('Gemma ist noch nicht auf dem Gerät');
  expect(bodies).toHaveLength(0);
});
it('says why the AI refused', async () => {
  google();
  status = 429;
  expect(await ask({ image: ['data:1'] })).toMatchObject({ text: '', why: 'Das Gratis-Limit von Google ist gerade erreicht. Versuch es später noch einmal.' });
});
