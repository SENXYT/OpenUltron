import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown>][], reply: (_c: string, _a: Record<string, unknown>): unknown => undefined }));
vi.mock('@tauri-apps/api/core', () => ({
  Channel: class { onmessage = (_: unknown) => {}; },
  invoke: async (c: string, a: Record<string, unknown>) => (native.calls.push([c, a]), native.reply(c, a)),
}));

import { answer, awake, copyPcKeys, forgetPaidPcKeys, gemmaArgs, keyOwner, pcKeys, routes, setProven, sseText, tryKey, warmGemma, why, type Route } from './brain';
import { countsToday, restsUntil } from './limits';
import { loadLink } from './phone';

const NV = `nvapi-${'a'.repeat(40)}`;
const OR = `sk-or-v1-${'b'.repeat(40)}`;
const GO = `AQ.${'c'.repeat(40)}`;
const CL = `sk-ant-api03-${'e'.repeat(40)}`;
const OA = `sk-proj-${'f'.repeat(40)}`;
const link = { ...loadLink(), cloudKey: '' };
const ask = [
  { role: 'system', content: 'rules' },
  { role: 'user', content: 'What is this?' },
];
const names = (r: Route[]) => r.map((x) => x.name);
type Out = { onData: { onmessage: (m: unknown) => void } };
const sse = (t: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}`;
const all = async (r: Route, s = new AbortController().signal) => {
  let out = '';
  for await (const t of answer(r, ask, null, s)) out += t;
  return out;
};

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  native.calls = [];
  native.reply = () => undefined;
});
afterEach(() => vi.unstubAllGlobals());

describe('which brain answers', () => {
  it('uses the PC’s keys, but your own key wins', () => {
    const r = routes({ ...link, nvidia: NV }, { nvidia: 'pc-nv', openrouter: 'pc-or' }, ask, null, false);
    expect([...new Set(names(r))]).toEqual(['NVIDIA', 'OpenRouter']);
    expect([...new Set(r.map((x) => 'key' in x && x.key))]).toEqual([NV, 'pc-or']);
  });
  it('Gemma steps in last, or first when you choose so, and alone when there is no key', () => {
    expect(names(routes({ ...link, nvidia: NV }, {}, ask, null, true))).toEqual(['NVIDIA', 'Gemma']);
    expect(names(routes({ ...link, nvidia: NV, order: ['gemma'] }, {}, ask, null, true))).toEqual(['Gemma', 'NVIDIA']);
    expect(names(routes(link, {}, ask, null, true))).toEqual(['Gemma']);
    expect(routes(link, {}, ask, null, false)).toEqual([]);
  });
  it('picks a model that can see when there is a picture', () => {
    const model = (img: string | null) => routes(link, { openrouter: OR }, ask, img, false).map((x) => 'body' in x && x.body.model)[0];
    expect(model('data:image/jpeg;base64,x')).not.toBe(model(null));
  });
});

it.each([[NV, 'nvidia'], [` ${OR}\n`, 'openrouter'], [GO, 'google'], [`AIza${'d'.repeat(35)}`, 'google'], [`gsk_${'g'.repeat(40)}`, 'groq'], ['gsk_123', null], [CL, 'claude'], [OA, 'openai'], [`sk-ant-admin01-${'e'.repeat(40)}`, null], ['sk-proj-123', null], ['hello', null], ['', null]])('knows whose key it is: %s', (k, want) =>
  expect(keyOwner(k)).toBe(want),
);

describe('the PC’s keys', () => {
  it('are copied with the pairing key, and kept when the PC has none to give', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ nvidia: NV, openrouter: '' })));
    vi.stubGlobal('fetch', f);
    await copyPcKeys('https://pc.tail1.ts.net', 'pair');
    expect(f).toHaveBeenCalledWith('https://pc.tail1.ts.net/v1/ultron/phone/keys', expect.objectContaining({ headers: { 'X-Ultron-Phone': 'pair' } }));
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 })); // an older PC
    await copyPcKeys('https://pc.tail1.ts.net', 'pair');
    expect(pcKeys().nvidia).toBe(NV);
  });

  it('keeps paid keys off the phone unless includePaid is requested, and forgets them when disabled', async () => {
    const f = vi.fn(async (u: string) =>
      new Response(
        JSON.stringify({
          nvidia: NV,
          claude: CL,
          other: { base: 'https://api.deepseek.com/v1', key: 'ds-1', model: 'm' },
          paid_available: ['claude', 'other'],
        }),
      ),
    );
    vi.stubGlobal('fetch', f);

    await copyPcKeys('https://pc.tail1.ts.net', 'pair');
    expect(f).toHaveBeenCalledWith('https://pc.tail1.ts.net/v1/ultron/phone/keys', expect.anything());
    expect(pcKeys().nvidia).toBe(NV);
    expect(pcKeys().claude).toBeUndefined();
    expect(pcKeys().other).toBeUndefined();
    expect(pcKeys().paid_available).toEqual(['claude', 'other']);

    await copyPcKeys('https://pc.tail1.ts.net', 'pair', true);
    expect(f).toHaveBeenLastCalledWith('https://pc.tail1.ts.net/v1/ultron/phone/keys?paid=1', expect.anything());
    expect(pcKeys().claude).toBe(CL);
    expect(pcKeys().other?.key).toBe('ds-1');

    forgetPaidPcKeys();
    expect(pcKeys().nvidia).toBe(NV);
    expect(pcKeys().claude).toBeUndefined();
    expect(pcKeys().other).toBeUndefined();
    expect(pcKeys().paid_available).toEqual(['claude', 'other']);
  });
});

describe('answers', () => {
  const nvidia = () => routes(link, { nvidia: NV }, ask, null, false)[0];
  it('NVIDIA goes through the app, which web pages can’t call', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    native.reply = (c, a) => {
      const { onmessage } = (a as Out).onData;
      if (c.endsWith('|cloud')) [{ text: sse('Hello ') }, { text: ': ping' }, { text: sse('sir.') }, { text: 'data: [DONE]' }, { end: true }].forEach((m) => onmessage(m));
    };
    expect(await all(nvidia())).toBe('Hello sir.');
    expect(f).not.toHaveBeenCalled();
    expect(native.calls[0][1].url).toBe('https://integrate.api.nvidia.com/v1/chat/completions');
  });
  it('OpenRouter is called directly, across split packets', async () => {
    const text = `${sse('One ')}\n\n${sse('two.')}\n\ndata: [DONE]\n\n`;
    vi.stubGlobal('fetch', async () => new Response(new ReadableStream({
      start(c) {
        for (const part of text.match(/[\s\S]{1,17}/g)!) c.enqueue(new TextEncoder().encode(part));
        c.close();
      },
    })));
    expect(await all(routes(link, { openrouter: OR }, ask, null, false)[0])).toBe('One two.');
  });
  it('a refused key and a stop both end it', async () => {
    native.reply = (c) => { if (c.endsWith('|cloud')) throw '401'; };
    await expect(all(nvidia())).rejects.toThrow('401');
    native.reply = () => undefined; // never answers
    const c = new AbortController();
    const waiting = all(nvidia(), c.signal);
    c.abort();
    await expect(waiting).rejects.toThrow();
    expect(native.calls.some(([n]) => n.endsWith('|aistop'))).toBe(true);
  });
});

it('Gemma gets the rules, the last lines of the talk, and the picture', () => {
  const talk = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `${i}` }));
  const a = gemmaArgs([ask[0], ...talk, ask[1]], 'data:image/jpeg;base64,QUJD');
  expect(a).toMatchObject({ system: 'rules', ask: 'What is this?', image: 'QUJD' });
  expect(a.turns.map((t) => t.text)).toEqual(['12', '13', '14', '15', '16', '17', '18', '19']);
});

it('Google is asked directly, with a thinking level it accepts', () => {
  const [r] = routes({ ...link, google: GO }, {}, ask, 'data:image/jpeg;base64,x', false, { max_tokens: 300 });
  expect(r).toMatchObject({ name: 'Google', key: GO, body: { reasoning_effort: 'low', max_tokens: 2000 } });
  expect(why('Google', new Error('400'))).toMatch(/nimmt den Schlüssel nicht an/);
});

it('a paid AI never answers unless you switched that one on', () => {
  const other = { base: 'https://api.deepseek.com/v1', key: 'ds', model: 'x' };
  const all = { ...link, claude: CL, openai: OA, nvidia: NV, cloudKey: 'mine' };
  const got = (more: object) => [...new Set(names(routes({ ...all, ...more }, { claude: CL, openai: OA, openrouter: OR, other }, ask, null, true)))];
  expect(got({})).toEqual(['NVIDIA', 'OpenRouter', 'Gemma']);
  expect(got({ paid: 'claude' })).toEqual(['Claude', 'NVIDIA', 'OpenRouter', 'Gemma']);
  expect(got({ paid: 'other' })).toEqual(['Deine KI', 'NVIDIA', 'OpenRouter', 'Gemma']);
  expect(got({ off: ['nvidia'] })).toEqual(['OpenRouter', 'Gemma']);
  expect(why('OpenAI', new Error('429'))).toMatch(/genug Guthaben/);
});

it('Claude and OpenAI never get the temperature they refuse, not even as the PC’s own choice', () => {
  const extra = { temperature: 0.6, max_tokens: 300 };
  const other = { base: 'https://api.anthropic.com/v1', key: CL, model: 'claude-haiku-5-5' };
  for (const paid of ['claude', 'openai', 'other'] as const) {
    const r = routes({ ...link, claude: CL, openai: OA, nvidia: NV, paid }, { other }, ask, null, false, extra).map((x) => 'body' in x && [x.body.temperature, x.body.max_tokens, x.body.max_completion_tokens]);
    expect(r).toEqual([[undefined, undefined, 2000], [0.6, 300, undefined]]);
  }
});

it('loads Gemma early only when it will be the one to answer', async () => {
  let g = { state: 'ready', done: 1, lowMemory: false };
  native.reply = (c) => (c.endsWith('|gemmastatus') ? g : undefined);
  const warmed = async (l: typeof link) => {
    native.calls = [];
    await warmGemma(l);
    return native.calls.some(([c]) => c.endsWith('|gemmawarm'));
  };
  vi.stubGlobal('navigator', { onLine: true });
  expect(await warmed(link)).toBe(true); // no key
  expect(await warmed({ ...link, nvidia: NV })).toBe(false);
  expect(await warmed({ ...link, nvidia: NV, order: ['gemma'] })).toBe(true);
  vi.stubGlobal('navigator', { onLine: false });
  expect(await warmed({ ...link, nvidia: NV })).toBe(true);
  g = { ...g, lowMemory: true };
  expect(await warmed(link)).toBe(false);
});

it('says what to do when it fails', async () => {
  expect(why('NVIDIA', new Error('401'))).toMatch(/nimmt den Schlüssel nicht an/);
  expect(why('NVIDIA', new Error('429'))).toMatch(/Gratis-Limit/);
  expect(why('NVIDIA', new Error('UnknownHostException'))).toMatch(/Internet/);
  expect(() => sseText('data: {"error":{"message":"overloaded"}}')).toThrow('overloaded');
  native.reply = (c) => { if (c.endsWith('|cloud')) throw '403'; };
  expect(await tryKey(link, 'nvidia', NV)).toMatch(/nimmt den Schlüssel nicht an/);
  native.reply = (c) => { if (c.endsWith('|cloud')) throw '429'; }; // busy, but the key is right
  expect(await tryKey(link, 'nvidia', NV)).toBe('');
});

describe('your order, free limits and Pilot', () => {
  const keys = { ...link, google: GO, nvidia: NV, openrouter: OR, groq: `gsk_${'g'.repeat(40)}` };
  const order = (r: Route[]) => [...new Set(names(r))];

  it('asks Google, NVIDIA, OpenRouter, Groq and then Gemma, or in the order you chose', () => {
    expect(order(routes(keys, {}, ask, null, true))).toEqual(['Google', 'NVIDIA', 'OpenRouter', 'Groq', 'Gemma']);
    expect(order(routes({ ...keys, order: ['groq', 'gemma', 'nonsense', 'groq'] }, {}, ask, null, true))).toEqual(['Groq', 'Gemma', 'Google', 'NVIDIA', 'OpenRouter']);
  });

  it('gives each Groq model only settings it takes', () => {
    const groq = { ...link, groq: keys.groq };
    expect(routes(groq, {}, ask, null, false)[0]).toMatchObject({ url: 'https://api.groq.com/openai/v1/chat/completions', body: { model: 'openai/gpt-oss-120b', reasoning_effort: 'low', include_reasoning: false } });
    const [sees] = routes(groq, {}, ask, 'data:image/jpeg;base64,x', false);
    expect(sees).toMatchObject({ body: { model: 'qwen/qwen3.8-27b', reasoning_effort: 'none' } });
    expect('body' in sees && 'include_reasoning' in sees.body).toBe(false);
  });

  it('lets one whose limit is used up rest, and asks it again later by itself', async () => {
    native.reply = (c) => { if (c.endsWith('|cloud')) throw '429 {"retry":"120","body":""}'; };
    const both = () => routes({ ...link, nvidia: NV }, {}, ask, null, true);
    await expect(all(both()[0])).rejects.toThrow('429');
    expect(names(awake(both()))).toEqual(['Gemma']);
    expect(countsToday()).toEqual({ NVIDIA: 1 });
    expect(names(awake(both(), Date.now() + 121_000))).toEqual(['NVIDIA', 'Gemma']);
    const alone = routes({ ...link, nvidia: NV }, {}, ask, null, false);
    expect(awake(alone)).toEqual(alone); // nobody else left: asking beats saying nothing
  });

  it('a refused key doesn’t rest: a new one works at once', async () => {
    native.reply = (c) => { if (c.endsWith('|cloud')) throw '401'; };
    const [r] = routes({ ...link, nvidia: NV }, {}, ask, null, false);
    await expect(all(r)).rejects.toThrow('401');
    expect('id' in r && restsUntil(r.id)).toBe(0);
  });

  it('Pilot takes only AIs that steer reliably, never Gemma, and Groq after it passed the test', () => {
    const pilot = () => order(routes({ ...keys, order: ['gemma', 'groq'] }, {}, ask, null, true, {}, true));
    expect(pilot()).toEqual(['Google', 'NVIDIA', 'OpenRouter']);
    setProven('Groq openai/gpt-oss-120b', true);
    expect(pilot()).toEqual(['Groq', 'Google', 'NVIDIA', 'OpenRouter']);
    setProven('Groq openai/gpt-oss-120b', false);
    expect(pilot()).toEqual(['Google', 'NVIDIA', 'OpenRouter']);
  });
});
