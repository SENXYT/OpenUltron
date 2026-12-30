/**
 * What answers when the phone works without the PC: cloud keys, free and paid (yours, or
 * the PC's, copied when you link), and Google's Gemma running on the phone itself.
 * One that fails hands over to the next, which on the PC is OmniRoute's job.
 */
import { Channel, invoke } from '@tauri-apps/api/core';
import { isTauri } from './api';
import { AiError, counted, pause, restsUntil, worked } from './limits';
import { CLOUDS, FREE, orderOf, type Provider } from './models';
import { withImage, type PhoneLink, type Pictures } from './phone';
import { clearVaultPcKeys, readVaultPcKeys, writeVaultPcKeys, type VaultPcKeys } from './vault';

export { FREE, type Provider };

type Msg = { role: string; content: string };
type Other = { base: string; key: string; model: string };
/** The ones that cost you money. They answer only after you switch one on; 'other' is any AI you or the PC set up by address. */
export type Paid = 'claude' | 'openai' | 'other';
export type AiKeys = VaultPcKeys;
export type CloudRoute = { name: string; id: string; url: string; key: string; body: Record<string, unknown> };
export type Route = CloudRoute | { name: 'Gemma' };

// ----------------------------------------------------- the PC's keys on the phone
export function pcKeys(): AiKeys {
  return readVaultPcKeys();
}

export const forgetPcKeys = (): void => {
  void clearVaultPcKeys();
};

export const forgetPaidPcKeys = (): void => {
  const next = { ...readVaultPcKeys() };
  delete next.claude;
  delete next.openai;
  delete next.other;
  void writeVaultPcKeys(next);
};

/** Copy the PC's AI keys, each time the phone links. Paid keys stay on the PC unless requested. */
export async function copyPcKeys(address: string, key: string, includePaid = false): Promise<boolean> {
  try {
    const query = includePaid ? '?paid=1' : '';
    const r = await fetch(`${address}/v1/ultron/phone/keys${query}`, {
      headers: { 'X-Ultron-Phone': key },
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return false;
    const data = (await r.json()) as AiKeys;
    if (includePaid) {
      await writeVaultPcKeys(data);
      return true;
    }
    const next: AiKeys = { ...data };
    const paidAvail = new Set<string>(next.paid_available ?? []);
    for (const p of ['claude', 'openai', 'other'] as const) {
      if (next[p]) paidAvail.add(p);
      delete next[p];
    }
    if (paidAvail.size) next.paid_available = [...paidAvail];
    await writeVaultPcKeys(next);
    return true;
  } catch {
    return false;
  }
}

/** "nvapi-…", "sk-or-…", "gsk_…", "AQ.…", "AIza…", "sk-ant-api…", "sk-proj-…": whose key it is, so nobody has to choose. */
export function keyOwner(key: string): Provider | null {
  const k = key.trim();
  if (/^sk-ant-api\S{20,}$/.test(k)) return 'claude';
  if (/^sk-(proj|svcacct)-\S{20,}$/.test(k)) return 'openai';
  if (/^gsk_\S{20,}$/.test(k)) return 'groq';
  return /^nvapi-\S{20,}$/.test(k) ? 'nvidia' : /^sk-or-\S{20,}$/.test(k) ? 'openrouter' : /^(AQ\.|AIza)\S{20,}$/.test(k) ? 'google' : null;
}

/** Names of the clouds the phone can use now. */
export const cloudNames = (link: PhoneLink, pc: AiKeys = pcKeys()): string[] => [...new Set(routes(link, pc, [], null, false).map((r) => r.name))];

/** Models that passed the Pilot test on this tablet (pilotTest.ts), as "Provider model". */
const PROVEN = 'ultron.pilot.proven';
export function provenPilots(): string[] {
  try {
    const kept = JSON.parse(localStorage.getItem(PROVEN) || '[]');
    return Array.isArray(kept) ? kept.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
export const setProven = (id: string, ok: boolean): void =>
  localStorage.setItem(PROVEN, JSON.stringify([...provenPilots().filter((x) => x !== id), ...(ok ? [id] : [])]));

/** Is Gemma the first one asked? */
export const gemmaFirst = (link: PhoneLink): boolean => orderOf(link.order)[0] === 'gemma';

/** Those that see, the clever ones first. */
const cleverest = (c: { sees: string[]; smart?: string[] }) => {
  const rank = (m: string) => (c.smart?.includes(m) ? c.smart.indexOf(m) : 99);
  return [...c.sees].sort((a, b) => rank(a) - rank(b));
};

/**
 * Everything that may answer, in your order. Your own key wins over the PC's. Never a paid AI you didn't switch on.
 * pilot: only those that steer apps reliably, and never Gemma. smart: the clever models first, with more thinking.
 */
export function routes(link: PhoneLink, pc: AiKeys, messages: Msg[], image: Pictures, gemma: boolean, extra: object = {}, pilot = false, smart = false): Route[] {
  const proven = pilot ? provenPilots() : [];
  const make = (name: string, o: Other, more: object = {}): CloudRoute => {
    const body: Record<string, unknown> = { ...extra, ...more, model: o.model, messages: withImage(messages, image) };
    if (/^https:\/\/api\.(anthropic|openai)\.com\//.test(o.base)) {
      // Their new models refuse a temperature, and count silent thinking as length.
      delete body.temperature;
      delete body.max_tokens;
      body.max_completion_tokens = 2000;
    }
    return { name, id: `${name} ${o.model}`, key: o.key, url: `${o.base.replace(/\/+$/, '')}/chat/completions`, body };
  };
  const from = (p: Provider): CloudRoute[] => {
    const c = CLOUDS[p];
    const key = link[p] || pc[p];
    if (!key) return [];
    const models = pilot ? [...new Set([...(c.drives ?? []), ...c.text.filter((m) => proven.includes(`${c.name} ${m}`))])] : image?.length ? (smart && Array.isArray(image) ? cleverest(c) : c.sees) : (smart && c.smart) || c.text;
    return models.map((model) => make(c.name, { base: c.base, key, model }, { ...c.more, ...(smart && c.smartMore), ...c.tune?.[model], ...(smart && c.smartTune?.[model]) }));
  };
  const other = link.cloudKey ? make('Deine KI', { base: link.cloudBase, key: link.cloudKey, model: link.cloudModel }) : pc.other && make('KI vom PC', pc.other);
  const paid = !link.paid ? [] : link.paid !== 'other' ? from(link.paid) : other && (!pilot || proven.includes(other.id)) ? [other] : [];
  return [
    ...paid,
    ...orderOf(link.order).flatMap((b): Route[] => (b === 'gemma' ? (gemma && !pilot ? [{ name: 'Gemma' }] : []) : link.off.includes(b) ? [] : from(b))),
  ];
}

/** Without those that rest because their free limit is used up. When everyone rests, asking again beats saying nothing. */
export function awake<R extends Route>(all: R[], now = Date.now()): R[] {
  const free = all.filter((r) => !('id' in r) || !restsUntil(r.id, now));
  return free.length ? free : all;
}

// --------------------------------------------------------------------- asking
/** Something the AI wants done or looked up (lib/mind.ts). */
export type Call = { name: string; args: Record<string, unknown> };
type Delta = { content?: string; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] };

/** One line of a streamed answer: its text, or null for anything else. Throws the service's error. */
export const sseText = (line: string): string | null => sseDelta(line)?.content || null;

function sseDelta(line: string): Delta | null {
  if (!line.startsWith('data:')) return null;
  let j;
  try {
    j = JSON.parse(line.slice(5));
  } catch {
    return null; // [DONE], keepalives
  }
  // A limit can also arrive inside a stream that began well.
  if (j.error) throw /^(?:429|402|5\d\d)$/.test(String(j.error.code)) ? new AiError(Number(j.error.code), '', line.slice(5, 4000)) : new Error(j.error.message || 'stream error');
  return j.choices?.[0]?.delta ?? null;
}

/** BrainPlugin.kt refuses with `429 {"retry":"37","body":"…"}`, or just a word. */
function toAiError(text: string): Error {
  const m = text.match(/^(\d{3})(?: (\{.*\}))?$/s);
  if (!m) return new Error(text);
  try {
    const more = JSON.parse(m[2] ?? '{}') as { retry?: string; body?: string };
    return new AiError(Number(m[1]), more.retry ?? '', more.body ?? '');
  } catch {
    return new AiError(Number(m[1]));
  }
}

/** Text as the app's own code (BrainPlugin.kt) sends it. */
let asked = 0;
async function* native(command: string, args: object, signal: AbortSignal): AsyncGenerator<string> {
  const id = ++asked; // two may run at once (race): stop only this one
  const got: string[] = [];
  let over = false;
  let failed: unknown = null;
  let wake = () => {};
  const onData = new Channel<{ text?: string; end?: boolean }>();
  onData.onmessage = (m) => {
    if (m.end) over = true;
    else if (m.text) got.push(m.text);
    wake();
  };
  const stop = () => {
    void invoke('plugin:ultronbrain|aistop', { id }).catch(() => undefined);
    wake();
  };
  signal.addEventListener('abort', stop);
  invoke(`plugin:ultronbrain|${command}`, { ...args, id, onData }).catch((e) => {
    failed = e ?? 'failed';
    wake();
  });
  try {
    for (;;) {
      signal.throwIfAborted();
      while (got.length) yield got.shift()!;
      if (failed) throw toAiError(errorText(failed));
      if (over) return;
      await new Promise<void>((r) => (wake = r));
    }
  } finally {
    signal.removeEventListener('abort', stop);
    if (!over && !failed && !signal.aborted) stop();
  }
}

const NO_CORS = /^https:\/\/(integrate\.api\.nvidia\.com|api\.anthropic\.com|api\.groq\.com|api\.z\.ai)\//; // refuse web pages

async function* web(url: string, key: string, body: string, signal: AbortSignal): AsyncGenerator<string> {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body, signal });
  if (!r.ok || !r.body) throw new AiError(r.status, r.headers.get('retry-after') ?? '', r.status === 429 || r.status === 402 ? (await r.text().catch(() => '')).slice(0, 4000) : '');
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (buf + value).split('\n');
    buf = lines.pop() ?? '';
    yield* lines;
  }
}

/** Gemma's request: the rules, the talk so far (its memory is small: the last 8 lines), the question. */
export function gemmaArgs(messages: Msg[], pictures: Pictures) {
  const image = Array.isArray(pictures) ? pictures[0] : pictures; // it sees one at a time
  const talk = messages.filter((m) => m.role !== 'system');
  return {
    system: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n'),
    turns: talk.slice(-9, -1).map((m) => ({ role: m.role, text: m.content })),
    ask: talk[talk.length - 1]?.content ?? '',
    image: image ? image.slice(image.indexOf(',') + 1) : '',
  };
}

const PATIENCE = 20_000; // a cloud that says nothing for this long hands over to the next

const handless = new Set<string>(); // models that refused a request with tools

/** Its words as they come. With *hands* it may ask for tools: *hands.calls* is filled at the end, then '' comes. */
export async function* answer(route: Route, messages: Msg[], image: Pictures, signal: AbortSignal, hands?: { tools: object[]; calls: Call[] }, patience = PATIENCE): AsyncGenerator<string> {
  counted(route.name);
  if (!('url' in route)) return yield* native('gemma', gemmaArgs(messages, image), signal);
  const quiet = new AbortController();
  // Until the first word, and between two words: a stream that stands still would hang here for good.
  const watch = () => setTimeout(() => quiet.abort(new Error('slow')), patience);
  let timer = watch();
  const both = AbortSignal.any([signal, quiet.signal]);
  const armed = hands && hands.tools.length && !handless.has(route.id) ? hands : null;
  const wanted: { at?: number; id?: string; name: string; args: string }[] = [];
  const body = JSON.stringify({ ...route.body, messages: withImage(messages, image), ...(armed && { tools: armed.tools }), stream: true });
  let spoke = false;
  try {
    for await (const line of NO_CORS.test(route.url)
      ? native('cloud', { url: route.url, key: route.key, body }, both)
      : web(route.url, route.key, body, both)) {
      const delta = sseDelta(line);
      const parts = armed ? delta?.tool_calls : undefined;
      if (!delta?.content && !parts?.length) continue;
      clearTimeout(timer);
      timer = watch();
      for (const p of parts ?? []) {
        let w = [...wanted].reverse().find((x) => p.index === undefined || x.at === p.index);
        // Some number every call 0, or none: a new name or id is a new call.
        if (!w || (p.id ? !!w.id && p.id !== w.id : !!p.function?.name && !!w.name)) wanted.push((w = { at: p.index, name: '', args: '' }));
        w.id ??= p.id;
        w.name ||= p.function?.name ?? '';
        w.args += p.function?.arguments ?? '';
      }
      if (!delta?.content) continue;
      if (!spoke) worked(route.id);
      spoke = true;
      yield delta.content;
    }
    for (const w of wanted) {
      if (!w.name) continue;
      try {
        const args: unknown = JSON.parse(w.args || '{}');
        if (args && typeof args === 'object') armed?.calls.push({ name: w.name, args: args as Record<string, unknown> });
      } catch {
        /* cut off in the middle: not done rather than guessed */
      }
    }
    // Only now it has said something: an AI whose call is broken hands over to the next one.
    if (hands?.calls.length) {
      if (!spoke) worked(route.id);
      yield '';
    }
  } catch (e) {
    // Some models take no tools: then without, and from now on at once.
    if (armed && !spoke && !signal.aborted && e instanceof AiError && (e.status === 400 || e.status === 404 || e.status === 422)) {
      clearTimeout(timer);
      yield* answer(route, messages, image, signal, undefined, patience);
      handless.add(route.id);
      return;
    }
    // Its limit is used up, or it is overloaded: the next questions go straight to someone else for a while.
    if (!signal.aborted && e instanceof AiError && (e.status === 429 || e.status === 402 || e.status >= 500)) pause(route.id, e.status >= 500 ? 'slow' : e);
    else if (!signal.aborted && quiet.signal.aborted) pause(route.id, 'slow');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export type Said = { route: Route; text: string; calls: Call[] };
type Race = {
  ask: (r: Route) => Msg[];
  image: Pictures;
  signal: AbortSignal;
  hedge: number; // ms until the next one is asked too
  patience?: number; // ms of silence until it counts as gone
  tools?: object[];
  asked?: (r: Route) => void;
  failed: (r: Route, e: unknown) => void; // null: it said nothing
};
/**
 * The first one that answers. An AI that says nothing for *hedge* ms gets company from the next one, of another provider
 * if there is one, and whoever speaks first goes on alone. Gemma never runs beside another: it needs the whole tablet.
 */
export async function* race(all: Route[], o: Race): AsyncGenerator<Said> {
  type Runner = { route: Route; stop: AbortController; calls: Call[]; it: AsyncGenerator<string>; first: Promise<{ r: Runner; got?: IteratorResult<string>; e?: unknown }> };
  const left = [...all];
  const running = new Set<Runner>();
  const start = (i: number) => {
    const [route] = left.splice(i, 1);
    o.asked?.(route);
    const stop = new AbortController();
    const calls: Call[] = [];
    const it = answer(route, o.ask(route), o.image, AbortSignal.any([o.signal, stop.signal]), o.tools?.length ? { tools: o.tools, calls } : undefined, o.patience);
    const r = { route, stop, calls, it } as Runner;
    r.first = it.next().then((got) => ({ r, got }), (e: unknown) => ({ r, e }));
    running.add(r);
  };
  const beside = () => {
    if (running.size > 2 || [...running].some((r) => !('url' in r.route))) return -1;
    const other = left.findIndex((x) => 'url' in x && ![...running].some((r) => r.route.name === x.name));
    return other < 0 ? left.findIndex((x) => 'url' in x) : other;
  };
  try {
    while (left.length || running.size) {
      o.signal.throwIfAborted();
      if (!running.size) start(0);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = beside() < 0 ? [] : [new Promise<null>((r) => (timer = setTimeout(() => r(null), o.hedge)))];
      const now = await Promise.race([...[...running].map((r) => r.first), ...late]).finally(() => clearTimeout(timer));
      if (!now) {
        start(beside());
        continue;
      }
      const { r, got, e } = now;
      running.delete(r);
      if (!got || got.done) {
        o.signal.throwIfAborted();
        o.failed(r.route, e ?? null);
        continue;
      }
      // It was too slow: the next questions go straight to the quicker one for a minute.
      for (const slow of running) {
        slow.stop.abort();
        if ('id' in slow.route && all.indexOf(slow.route) < all.indexOf(r.route)) pause(slow.route.id, 'slow');
      }
      running.clear();
      yield { route: r.route, text: got.value, calls: r.calls };
      for await (const text of r.it) yield { route: r.route, text, calls: r.calls };
      return;
    }
  } finally {
    running.forEach((r) => r.stop.abort());
  }
}

/** Opens the line to the first AI while you still speak: saves a moment of the answer. */
export function preconnect(route: Route | undefined): void {
  if (!route || !('url' in route) || NO_CORS.test(route.url)) return;
  const l = Object.assign(document.createElement('link'), { rel: 'preconnect', href: new URL(route.url).origin, crossOrigin: 'anonymous' });
  document.head.append(l);
  setTimeout(() => l.remove(), 10_000);
}

/** An error's own words. Android's plugins reject with an object that isn't an Error: String() of it says nothing. */
export const errorText = (e: unknown): string => String((e as Error)?.message ?? e);

/** Why it didn't answer, in words that say what to do. */
export function why(name: string, e: unknown): string {
  const m = errorText(e);
  if (/^40[13]$/.test(m) || (name === 'Google' && m === '400')) return `${name} nimmt den Schlüssel nicht an. Kopiere ihn noch einmal oder erstelle einen neuen. Ein ganz neuer Schlüssel braucht manchmal eine Minute.`;
  if (/^4(00|29)$/.test(m) && /^(Claude|OpenAI)$/.test(name)) return `${name} lehnt ab. Prüfe, ob du dort genug Guthaben hast.`;
  if (m === '402') return `Bei ${name} ist das Guthaben für diesen Schlüssel aufgebraucht.`;
  if (m === '429') return `Das Gratis-Limit von ${name} ist gerade erreicht. Ich versuche es später von selbst wieder.`;
  if (/^4\d\d$/.test(m)) return `${name} hat die Anfrage nicht verstanden (${m}).`;
  if (/^5\d\d$|slow|Timeout/i.test(m)) return `${name} ist gerade überlastet. Versuch es gleich noch einmal.`;
  if (/fetch|network|UnknownHost|Connect|Socket/i.test(m)) return `${name} ist nicht erreichbar. Prüfe dein Internet.`;
  return m.startsWith(name) ? m : `${name} hat nicht geantwortet (${m}).`;
}

/** Try a new key with a tiny question. Returns '' when it works, else what to do. */
export async function tryKey(link: PhoneLink, p: Provider, key: string): Promise<string> {
  const ask = [{ role: 'user', content: 'Say OK.' }];
  const [route] = routes({ ...link, cloudKey: '', nvidia: '', openrouter: '', google: '', groq: '', claude: '', openai: '', [p]: key, off: [], paid: FREE.includes(p) ? '' : (p as Paid) }, {}, ask, null, false, { max_tokens: 8 });
  try {
    for await (const _ of answer(route, ask, null, AbortSignal.timeout(25_000))) break;
    return '';
  } catch (e) {
    // The free limit or a busy moment: the key itself is fine.
    return /^(429|5\d\d)$/.test((e as Error).message) ? '' : why(CLOUDS[p].name, e);
  }
}

// ---------------------------------------------------------------------- gemma
export type GemmaState = { state: 'none' | 'loading' | 'waiting' | 'checking' | 'ready' | 'failed'; done: number; lowMemory: boolean };
export const gemmaState = (): Promise<GemmaState> =>
  invoke<GemmaState>('plugin:ultronbrain|gemmastatus').catch(() => ({ state: 'none', done: 0, lowMemory: false }) as GemmaState);
/** Load Gemma before you ask, when it is the one that will answer. */
export async function warmGemma(link: PhoneLink): Promise<void> {
  const g = await gemmaState();
  if (g.state !== 'ready' || g.lowMemory) return;
  if (gemmaFirst(link) || !navigator.onLine || !cloudNames(link).length) await invoke('plugin:ultronbrain|gemmawarm').catch(() => undefined);
}
export const gemmaGet = (): Promise<void> => invoke('plugin:ultronbrain|gemmaget');
export const gemmaDelete = (): Promise<void> => invoke('plugin:ultronbrain|gemmadelete');
const REPO = 'https://github.com/SENXYT/OpenUltron';
/** The pages the web app opens itself; the same addresses as PAGES in BrainPlugin.kt. */
const WEB_PAGES = { star: REPO, original: 'https://github.com/codeWithNitish01/OpenUltron', privacy: `${REPO}#privacy`, instagram: 'https://www.instagram.com/mrashwathama' };
export async function openKeyPage(page: Provider | 'star' | 'original' | 'releases' | 'privacy' | 'credits' | 'instagram' | 'syncrepo' | 'synctoken'): Promise<void> {
  if (!isTauri() && page in WEB_PAGES) window.open(WEB_PAGES[page as keyof typeof WEB_PAGES], '_blank', 'noopener');
  else await invoke('plugin:ultronbrain|open', { page });
}
/** The UPI QR code, into the phone's gallery. */
export async function saveQr(): Promise<void> {
  const bytes = new Uint8Array(await (await fetch('/support/upi.png')).arrayBuffer());
  await invoke('plugin:ultronbrain|saveqr', { png: btoa(String.fromCharCode(...bytes)) });
}
export const pasteKey = async (): Promise<string> => (await invoke<{ text?: string }>('plugin:ultronbrain|paste')).text ?? '';
