import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ Channel: class { onmessage = (_: unknown) => {}; }, invoke: async () => undefined }));
import { race, routes, type CloudRoute, type Route } from './brain';
import { countsToday, restsUntil } from './limits';
import { loadLink } from './phone';

type Plan = { after?: number; say?: string[]; status?: number; lines?: object[] };
const enc = new TextEncoder();
let plans: Record<string, Plan>;
let bodies: Record<string, unknown>[];
const cloud = (name: string): CloudRoute => ({ name, id: `${name} m`, key: 'k', url: `https://${name.toLowerCase()}.test/chat/completions`, body: { model: 'm' } });
const wait = (ms: number, signal: AbortSignal) => new Promise<void>((ok, no) => { const t = setTimeout(ok, ms); signal.addEventListener('abort', () => (clearTimeout(t), no(signal.reason))); });

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  bodies = [];
  vi.stubGlobal('fetch', async (url: string, o: { body: string; signal: AbortSignal }) => {
    const plan = plans[new URL(url).hostname.split('.')[0]];
    const body = JSON.parse(o.body);
    bodies.push(body);
    await wait(plan.after ?? 0, o.signal);
    if (plan.status && !(plan.status === 400 && !body.tools)) return new Response('', { status: plan.status });
    const lines = plan.lines ?? (plan.say ?? []).map((content) => ({ choices: [{ delta: { content } }] }));
    return new Response(new ReadableStream({ start(c) { for (const l of lines) c.enqueue(enc.encode(`data: ${JSON.stringify(l)}\n`)); c.close(); } }));
  });
});
afterEach(() => vi.unstubAllGlobals());

const run = async (all: Route[], more: { hedge?: number; tools?: object[]; signal?: AbortSignal } = {}) => {
  const failed: string[] = [];
  let text = '';
  let who = '';
  let calls: unknown[] = [];
  const t = Date.now();
  for await (const s of race(all, { ask: () => [{ role: 'user', content: 'Hallo' }], image: null, signal: new AbortController().signal, hedge: 40, failed: (r, e) => void failed.push(`${r.name} ${e ? (e as Error).message : 'nichts'}`), ...more })) {
    text += s.text;
    who = s.route.name;
    calls = s.calls;
  }
  return { text, who, calls, failed, ms: Date.now() - t };
};

it('a quick first one answers alone: nobody else is asked', async () => {
  plans = { a: { say: ['Hal', 'lo'] }, b: { say: ['x'] } };
  expect(await run([cloud('A'), cloud('B')])).toMatchObject({ text: 'Hallo', who: 'A' });
  expect(countsToday()).toEqual({ A: 1 });
});
it('sends each one what it is asked now, not what the route was made with', async () => {
  plans = { a: { say: ['ja'] } };
  const made = { ...cloud('A'), body: { model: 'm', messages: [{ role: 'user', content: 'alt' }] } };
  await run([made]);
  expect(bodies[0].messages).toEqual([{ role: 'user', content: 'Hallo' }]);
});
it('a slow one gets company, the first to speak goes on alone, and the slow one rests a minute', async () => {
  plans = { a: { after: 5000, say: ['spät'] }, b: { say: ['schnell', ' da'] } };
  const r = await run([cloud('A'), cloud('B')]);
  expect(r).toMatchObject({ text: 'schnell da', who: 'B' });
  expect(r.ms).toBeLessThan(1000);
  expect(restsUntil('A m')).toBeGreaterThan(0);
});
it('one that fails hands over at once, and one that says nothing too', async () => {
  plans = { a: { status: 429 }, b: { say: [] }, c: { say: ['ja'] } };
  expect(await run([cloud('A'), cloud('B'), cloud('C')], { hedge: 5000 })).toMatchObject({ text: 'ja', who: 'C', failed: ['A 429', 'B nichts'] });
});
it('when nobody answers it ends with every reason', async () => {
  plans = { a: { status: 401 }, b: { status: 503 } };
  expect(await run([cloud('A'), cloud('B')])).toMatchObject({ text: '', failed: ['A 401', 'B 503'] });
});
it('never starts Gemma beside another one', async () => {
  plans = { a: { after: 150, say: ['ich'] } };
  expect(await run([cloud('A'), { name: 'Gemma' }])).toMatchObject({ text: 'ich', who: 'A' });
  expect(countsToday()).toEqual({ A: 1 });
});
it('stops when you stop it', async () => {
  plans = { a: { after: 5000 } };
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 30);
  await expect(run([cloud('A')], { signal: stop.signal })).rejects.toThrow();
});
it('collects a tool call that arrives in pieces', async () => {
  const part = (f: object) => ({ choices: [{ delta: { tool_calls: [{ index: 0, function: f }] } }] });
  plans = { a: { lines: [part({ name: 'wetter', arguments: '' }), part({ arguments: '{"ort":' }), part({ arguments: '"Köln"}' })] } };
  expect(await run([cloud('A')], { tools: [{}] })).toMatchObject({ text: '', calls: [{ name: 'wetter', args: { ort: 'Köln' } }] });
});
it('keeps two calls apart, also when both are number 0 or have none', async () => {
  const call = (index: number | undefined, name: string, args: string) => ({ choices: [{ delta: { tool_calls: [{ index, function: { name, arguments: args } }] } }] });
  const calls = [{ name: 'web_suche', args: { frage: 'a' } }, { name: 'wetter', args: { ort: 'Köln' } }];
  for (const at of [0, undefined]) {
    plans = { a: { lines: [call(at, 'web_suche', '{"frage":"a"}'), call(at, 'wetter', '{"ort":"Köln"}')] } };
    expect(await run([cloud('A')], { tools: [{}] })).toMatchObject({ calls });
  }
});
it('a broken call is no answer: the next one is asked', async () => {
  plans = { a: { lines: [{ choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'wetter', arguments: '{"or' } }] } }] }] }, b: { say: ['ja'] } };
  expect(await run([cloud('A'), cloud('B')], { tools: [{}], hedge: 5000 })).toMatchObject({ text: 'ja', who: 'B', failed: ['A nichts'] });
});
it('with one provider only, its next model helps out', async () => {
  plans = { a: { after: 5000 } };
  const second = { ...cloud('B'), name: 'A' };
  plans.b = { say: ['ich'] };
  const r = await run([cloud('A'), second]);
  expect(r.text).toBe('ich');
  expect(r.ms).toBeLessThan(1000);
});
it('asks again without tools when a model takes none, and remembers it', async () => {
  plans = { d: { status: 400, say: ['ohne'] } };
  expect(await run([cloud('D')], { tools: [{}] })).toMatchObject({ text: 'ohne' });
  await run([cloud('D')], { tools: [{}] });
  expect(bodies.map((b) => 'tools' in b)).toEqual([true, false, false]);
});
it('takes the clever models for hard questions', () => {
  const link = { ...loadLink(), google: 'g', groq: 'q' };
  const of = (smart: boolean) => routes(link, {}, [], null, false, {}, false, smart).map((r) => 'body' in r && [r.body.model, r.body.reasoning_effort]);
  expect(of(false)[0]).toEqual(['gemini-3.5-flash-lite', 'low']);
  expect(of(true)[0]).toEqual(['gemini-3.8-flash', 'medium']);
  expect(of(true)).toContainEqual(['openai/gpt-oss-120b', 'medium']);
});
