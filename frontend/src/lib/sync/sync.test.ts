/** Two devices and a GitHub made of a Map. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const devices = [new Map<string, string>(), new Map<string, string>()];
let on = 0;
const links: Record<string, string>[] = [{}, {}];
vi.mock('../phone', () => ({ LINKED: 'x', loadLink: () => ({ sync: '', google: '', nvidia: '', openrouter: '', groq: '', ...links[on] }), saveSync: (sync: string) => (links[on] = { ...links[on], sync }), saveLink: (l: Record<string, string>) => (links[on] = l) }));

const hub = { file: null as null | { b64: string; sha: string }, n: 0, puts: 0, isPrivate: true, push: true, status: 0, before: null as null | (() => Promise<void> | void), seen: [] as { url: string; auth: string; body: string }[] };
const reply = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => new Response(status === 304 ? null : JSON.stringify(body), { status, headers });
const fetchMock = async (url: string, init: RequestInit = {}) => {
  const h = new Headers(init.headers);
  hub.seen.push({ url, auth: h.get('Authorization') ?? '', body: String(init.body ?? '') });
  if (hub.status) return reply(hub.status);
  if (!url.includes('/contents/')) return reply(200, { private: hub.isPrivate, permissions: { push: hub.push } });
  if (init.method === 'PUT') {
    const wait = hub.before;
    hub.before = null;
    await wait?.();
    const b = JSON.parse(String(init.body)) as { content: string; sha?: string };
    if ((hub.file?.sha ?? undefined) !== b.sha) return reply(hub.file && !b.sha ? 422 : 409);
    hub.file = { b64: b.content, sha: `s${++hub.n}` };
    hub.puts++;
    return reply(200, { content: { sha: hub.file.sha } });
  }
  if (!hub.file) return reply(404);
  if (h.get('If-None-Match') === hub.file.sha) return reply(304);
  return reply(200, { content: hub.file.b64, sha: hub.file.sha }, { etag: hub.file.sha });
};

type Row = { id: string; text: string; edited?: number };
/** The module twice: each device has a memory of its own. */
async function device(n: number) {
  vi.resetModules();
  on = n;
  const { shelf } = await import('../extras/keep');
  const sync = await import('./sync');
  const list = shelf<Row>('list', (r) => typeof r.text === 'string');
  sync.share(list);
  const as = async <T,>(f: () => T | Promise<T>) => ((on = n), await f());
  return { list, sync, as, texts: () => as(() => list.read().map((r) => r.text).sort()) };
}
let pair: { repo: string; token: string; key: string };
beforeEach(async () => {
  devices.forEach((d) => d.clear());
  links[0] = {};
  links[1] = {};
  Object.assign(hub, { file: null, n: 0, puts: 0, isPrivate: true, push: true, status: 0, before: null, seen: [] });
  vi.stubGlobal('localStorage', { getItem: (k: string) => devices[on].get(k) ?? null, setItem: (k: string, v: string) => devices[on].set(k, v), removeItem: (k: string) => devices[on].delete(k) });
  vi.stubGlobal('fetch', fetchMock);
  const { newKey } = await import('./box');
  pair = { repo: 'someone/ultron-abgleich', token: 'github_pat_1234567890abcdefghij', key: newKey() };
});

describe('two devices', () => {
  it('end up alike, and GitHub sees nothing of it', async () => {
    const a = await device(0), b = await device(1);
    await a.as(() => a.list.save([{ id: '1', text: 'Geheime Aufgabe' }]));
    await b.as(() => b.list.save([{ id: '2', text: 'Vom Handy' }]));
    expect(await a.as(() => a.sync.connect(pair))).toBeNull();
    expect(await b.as(() => b.sync.connect(pair))).toBeNull();
    expect(await a.as(() => a.sync.syncNow())).toBe(true);
    expect(await a.texts()).toEqual(['Geheime Aufgabe', 'Vom Handy']);
    expect(await b.texts()).toEqual(['Geheime Aufgabe', 'Vom Handy']);
    const all = JSON.stringify([hub.seen.map((s) => s.url + s.body), atob(hub.file!.b64)]);
    for (const secret of ['Geheime', 'Aufgabe', 'Handy', pair.key, pair.token]) expect(all).not.toContain(secret);
    expect(hub.seen.every((s) => s.url.startsWith('https://api.github.com/repos/someone/ultron-abgleich'))).toBe(true);
    // Nothing new: nothing is sent.
    const puts = hub.puts;
    await b.as(() => b.sync.syncNow());
    await a.as(() => a.sync.syncNow());
    expect(hub.puts).toBe(puts);
  });

  it('nothing is lost when both save at once', async () => {
    const a = await device(0), b = await device(1);
    await a.as(() => a.sync.connect(pair));
    await b.as(() => b.sync.connect(pair));
    await a.as(() => a.list.save([{ id: '1', text: 'a' }]));
    // While the tablet is about to send, the phone is faster.
    hub.before = async () => {
      await b.as(() => b.list.save([{ id: '2', text: 'b' }]));
      await b.as(() => b.sync.syncNow());
      on = 0;
    };
    expect(await a.as(() => a.sync.syncNow())).toBe(true);
    await b.as(() => b.sync.syncNow());
    expect([await a.texts(), await b.texts()]).toEqual([['a', 'b'], ['a', 'b']]);
  });

  it('keeps what a newer version shares and this one does not know', async () => {
    const a = await device(0), b = await device(1);
    const { shelf } = await import('../extras/keep');
    const more = shelf<Row>('new', (r) => typeof r.text === 'string');
    b.sync.share(more);
    await b.as(() => more.save([{ id: 'x', text: 'neu' }]));
    await b.as(() => b.sync.connect(pair));
    await a.as(() => a.sync.connect(pair));
    await a.as(() => a.list.save([{ id: '1', text: 'a' }]));
    await a.as(() => a.sync.syncNow());
    await b.as(() => more.save([]));
    await b.as(() => b.sync.syncNow());
    expect(await b.texts()).toEqual(['a']);
    expect(await b.as(() => more.rows())).toMatchObject([{ id: 'x', gone: true }]);
  });
});

describe('does not connect', () => {
  const cases: [string, () => void][] = [['public', () => void (hub.isPrivate = false)], ['rights', () => void (hub.push = false)], ['token', () => void (hub.status = 401)], ['repo', () => void (hub.status = 404)]];
  it.each(cases)('%s', async (why, set) => {
    const a = await device(0);
    set();
    expect(await a.as(() => a.sync.connect(pair))).toBe(why);
    expect(await a.as(() => a.sync.pair())).toBeNull();
    expect(hub.puts).toBe(0);
  });
  it('with another key: what is there stays as it is', async () => {
    const a = await device(0), b = await device(1);
    await a.as(() => a.sync.connect(pair));
    const was = hub.file;
    const { newKey } = await import('./box');
    expect(await b.as(() => b.sync.connect({ ...pair, key: newKey() }))).toBe('key');
    expect(hub.file).toBe(was);
    expect(await b.as(() => b.sync.pair())).toBeNull();
  });
});

describe('the code for the other device', () => {
  it('there and back, and nothing else gets in', async () => {
    const { syncCode, readSyncCode, repoOf } = await import('./code');
    const code = { pair, ai: { google: 'AIzaSyExample_1234567890', groq: 'gsk_example1234567890' } };
    expect(readSyncCode(syncCode(code))).toEqual(code);
    for (const bad of ['', 'ultron-link:x.ts.net#abc', syncCode(code).replace(pair.key, 'short'), syncCode(code).replace('someone/', '../'), syncCode(code).replace(pair.token, 'a b')]) expect(readSyncCode(bad)).toBeNull();
    expect(['https://github.com/Some-One/ultron-abgleich', 'some/x.git', ' someone ', 'a b', 'https://evil.example/x'].map(repoOf)).toEqual(['Some-One/ultron-abgleich', 'some/x', 'someone/ultron-abgleich', '', '']);
  });
});
