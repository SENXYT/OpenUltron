/**
 * A phone's link to the desktop Ultron: the Android app, or the web app the PC serves.
 *
 * Synced: the PC answered at the saved Tailscale address with the pairing key,
 * so the phone uses the PC's brain, tools, voice and shared history.
 * Standalone: no PC in reach, so the phone talks to a cloud model with the
 * user's own key, speaks with Android's voice, and queues chat lines to upload
 * to the PC's history on the next sync.
 *
 * The web app (an iPhone, or any phone's browser) is served by the PC at its Tailscale
 * address, so its calls are same-origin. It needs the pairing key, and it is only a
 * remote control: it has no standalone mode and never gets the AI keys.
 *
 * On the PC (browser HUD or desktop app) none of this applies: hub() is '' and
 * every call stays same-origin, exactly as before.
 */
import { invoke } from '@tauri-apps/api/core';
import { authHeaders, isTauri } from './api';
import { copyPcKeys, type Paid, type Provider } from './brain';
import { parseTailnetAddress } from './qr';
import { getLinkSecrets, LINK_SECRET_KEYS, saveLinkSecrets, useVault, type LinkSecrets } from './vault';

export type PhoneLink = {
  address: string; // https://my-pc.tail1234.ts.net (from Settings on the PC)
  key: string; // pairing key shown on the PC
  cloudBase: string; // OpenAI-compatible endpoint for standalone mode
  cloudKey: string;
  cloudModel: string;
  standalone: boolean; // chosen in Settings: never use the PC
  nvidia: string; // free keys, added in the setup screen (lib/brain.ts)
  openrouter: string;
  google: string;
  groq: string;
  sync: string; // the shared store of your devices (lib/sync/sync.ts), as JSON
  claude: string;
  openai: string;
  paid: Paid | ''; // the one paid AI you switched on, if any
  off: Provider[]; // free ones you switched off
  shareMemory: boolean; // may online AIs see what you had it remember? Otherwise only Gemma does
  order: string[]; // who answers first (lib/models.ts); empty: the usual order
};

const LINK = 'ultron.phone';
const QUEUE = 'ultron.phone.queue';
const DEFAULTS: PhoneLink = {
  address: '',
  key: '',
  cloudBase: 'https://openrouter.ai/api/v1',
  cloudKey: '',
  cloudModel: 'google/gemini-2.5-flash',
  standalone: false,
  nvidia: '',
  openrouter: '',
  google: '',
  groq: '',
  sync: '',
  claude: '',
  openai: '',
  paid: '',
  off: [],
  shareMemory: false,
  order: [],
};

/** An iPad asks for desktop pages and says it is a Mac; no Mac has a touch screen. */
export const isPhoneDevice = (userAgent: string, maxTouchPoints = 0): boolean =>
  /Android|iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

/** The Android app, with its own voice, commands, Pilot and brains. */
export const onNativePhone = (): boolean => isTauri() && /Android/i.test(navigator.userAgent);
/** The web app in a phone's browser or on its home screen. */
export const onWebPhone = (): boolean =>
  !isTauri() && typeof navigator !== 'undefined' && isPhoneDevice(navigator.userAgent, navigator.maxTouchPoints);
export const onPhone = (): boolean => onNativePhone() || onWebPhone();
/**
 * What the HUD tells the PC about its microphone. "1" makes the desktop app rest its own mic and
 * leave reminders to the HUD, so a phone never says it: its microphone isn't the PC's.
 */
export const hudListening = (mic: boolean): 0 | 1 => (mic && !onWebPhone() ? 1 : 0);

/** What the web app opens to pair. Browsers never send what follows the '#'. */
export const setupLink = (address: string, key: string): string => `${address}/ultron#pair=${encodeURIComponent(key)}`;

/** Web app: keep the key from a setup link, and take it out of the address bar. */
function keyFromSetupLink(link: PhoneLink): PhoneLink {
  const key = new URLSearchParams(window.location.hash.slice(1)).get('pair')?.trim();
  if (!key) return link;
  const paired = { ...link, key };
  keepLink(paired);
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return paired;
}

export function loadLink(): PhoneLink {
  let link = DEFAULTS;
  try {
    const raw = JSON.parse(localStorage.getItem(LINK) || '{}') as Partial<PhoneLink> & { gemmaFirst?: boolean };
    // Up to 2.1 this was a switch: whoever wanted Gemma first keeps it first.
    const first = raw.gemmaFirst && !raw.order ? { order: ['gemma'] } : {};
    link = { ...DEFAULTS, ...raw, ...first, ...(useVault() ? getLinkSecrets() : {}) };
  } catch {
    /* nothing saved, or not readable */
  }
  return onWebPhone() ? keyFromSetupLink(link) : link;
}

/** sync changes only through saveSync: a settings page may still hold the link from before. */
export const saveLink = (l: PhoneLink): void => keepLink({ ...l, sync: loadLink().sync });
export const saveSync = (sync: string): void => keepLink({ ...loadLink(), sync });
export const LINKED = 'ultron:link'; // a window event: the link changed outside the settings
function keepLink(l: PhoneLink): void {
  const cleanAddress = l.address.trim().replace(/\/+$/, '');
  const full = { ...l, address: cleanAddress };
  if (useVault()) {
    const publicPart: Record<string, unknown> = { ...full };
    const secrets: LinkSecrets = {};
    for (const k of LINK_SECRET_KEYS) {
      if (l[k]) secrets[k] = l[k];
      delete publicPart[k];
    }
    void saveLinkSecrets(secrets, publicPart, full);
    return;
  }
  localStorage.setItem(LINK, JSON.stringify(full));
}

let synced = false;
export const isSynced = (): boolean => !onPhone() || synced;

/** Prefix for Ultron API calls: '' on the PC and in the web app, the PC's address in the synced Android app. */
export const hub = (): string => (onNativePhone() && synced ? loadLink().address : '');

/** The local model set on the PC (OMNIROUTE_LOCAL_FALLBACK), else `fallback` (#520). */
export async function localModel(fallback: string): Promise<string> {
  try {
    const r = await fetch(`${hub()}/v1/ultron/diagnostics`, { headers: authHeaders() });
    const name: unknown = r.ok && (await r.json()).local_model;
    return typeof name === 'string' && name ? name : fallback;
  } catch {
    return fallback;
  }
}

/** Is the PC reachable right now? Updates hub(). On sync, uploads queued chat. */
export async function checkLink(): Promise<boolean> {
  if (!onPhone()) return true;
  const { address, key, standalone, paid } = loadLink();
  const web = onWebPhone();
  const safeAddress = parseTailnetAddress(address);
  let ok = false;
  if ((web || (safeAddress && !standalone)) && key) {
    try {
      const r = await fetch(`${web ? '' : safeAddress}/v1/ultron/phone`, {
        headers: { 'X-Ultron-Phone': key },
        signal: AbortSignal.timeout(3000),
      });
      ok = r.ok;
    } catch {
      ok = false;
    }
  }
  const was = synced;
  synced = ok;
  if (ok && !was) await Promise.all([flushQueue(), !web && safeAddress ? copyPcKeys(safeAddress, key, !!paid) : undefined]);
  return ok;
}

// ------------------------------------------------------------- shared history
export type HistoryEntry = { id: string; ts: number; role: 'user' | 'ultron'; text: string; from?: string };

function readQueue(): HistoryEntry[] {
  try {
    return JSON.parse(localStorage.getItem(QUEUE) || '[]');
  } catch {
    return [];
  }
}

async function postHistory(entries: HistoryEntry[], headers: Record<string, string>): Promise<boolean> {
  try {
    const r = await fetch(`${hub()}/v1/ultron/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ entries }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

async function flushQueue(): Promise<void> {
  // The PC takes 200 lines at a time and drops the rest.
  for (let q = readQueue().slice(0, 200); q.length; q = readQueue().slice(0, 200)) {
    if (!(await postHistory(q, authHeaders()))) return;
    const sent = new Set(q.map((e) => e.id));
    localStorage.setItem(QUEUE, JSON.stringify(readQueue().filter((e) => !sent.has(e.id))));
  }
}

/** Forget lines still waiting for the PC (the main chat was deleted). */
export const dropQueue = (): void => localStorage.removeItem(QUEUE);

/** Store one exchange in the shared history (or queue it until the PC is back). */
export async function logTurn(user: string, reply: string): Promise<void> {
  const ts = Date.now() / 1000;
  const from = onPhone() ? 'phone' : 'pc';
  const id = () => `${from}-${crypto.randomUUID()}`;
  const entries: HistoryEntry[] = [
    { id: id(), ts, role: 'user', text: user, from },
    { id: id(), ts: ts + 0.001, role: 'ultron', text: reply, from },
  ];
  if (isSynced() && (await postHistory(entries, authHeaders()))) return;
  if (onPhone()) localStorage.setItem(QUEUE, JSON.stringify([...readQueue(), ...entries].slice(-400)));
}

export async function fetchHistory(limit = 30): Promise<HistoryEntry[]> {
  if (!isSynced()) return readQueue().slice(-limit);
  try {
    const r = await fetch(`${hub()}/v1/ultron/history?limit=${limit}`, { headers: authHeaders() });
    const entries = r.ok ? ((await r.json()).entries as HistoryEntry[] | undefined) : undefined;
    return entries ? [...entries, ...readQueue()].slice(-limit) : []; // with what still waits for the PC
  } catch {
    return [];
  }
}

// ------------------------------------------------- Android speech in and out
// Android's WebView has no Web Speech API, so the app's VoicePlugin (Kotlin)
// uses the phone's own recognizer and text-to-speech.

/** Listen for one sentence. Resolves '' on silence or no match. */
export async function listenOnce(lang: string, offline = false): Promise<string> {
  const r = await atMost(60_000, invoke<{ text?: string }>('plugin:ultronvoice|listen', { lang, offline }));
  return r?.text ?? '';
}

/** Ultron's own ears: he writes down what you say on the tablet itself, without Android's recognizer (OwnEars.kt). */
export type EarsState = { state: 'none' | 'loading' | 'waiting' | 'checking' | 'ready' | 'failed'; done: number };
export const earsState = (): Promise<EarsState> => invoke<EarsState>('plugin:ultronvoice|earsstatus').catch(() => ({ state: 'none', done: 0 }) as EarsState);
export const earsGet = (): Promise<void> => invoke('plugin:ultronvoice|earsget');
export const earsDelete = (): Promise<void> => invoke('plugin:ultronvoice|earsdelete');

/** Android's recognizer or voice sometimes never says that it is done. Then this does, or Ultron would stay deaf for good. */
function atMost<T>(ms: number, work: Promise<T>): Promise<T | undefined> {
  let late: ReturnType<typeof setTimeout>;
  const end = new Promise<undefined>((r) => (late = setTimeout(() => (stopNative(), r(undefined)), ms)));
  return Promise.race([work, end]).finally(() => clearTimeout(late));
}

/** *offline*: only a voice that is on the tablet; Google's online voices would get the text. */
export async function speakNative(text: string, lang: string, male: boolean, rate: number, offline = false, pitch = 1, volume = 1, voice = ''): Promise<void> {
  await atMost(15_000 + (text.length * 160) / Math.max(rate, 0.5), invoke('plugin:ultronvoice|speak', { text, lang, male, rate, offline, pitch, volume, voice }));
}

export type NativeVoice = { name: string; male?: boolean; online: boolean };
/** The voices the tablet has for that language. */
export const nativeVoices = (lang: string): Promise<NativeVoice[]> => invoke<{ voices: NativeVoice[] }>('plugin:ultronvoice|voices', { lang }).then((r) => r.voices, () => []);

export function stopNative(): void {
  void invoke('plugin:ultronvoice|stop').catch(() => undefined);
}

/** The text of a QR code in the camera's picture, or ''. Only the middle square is read. */
export async function readQr(v: HTMLVideoElement): Promise<string> {
  const side = Math.min(v.videoWidth, v.videoHeight);
  if (!side) return '';
  const n = Math.min(side, 720);
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, n, n);
  const px = g.getImageData(0, 0, n, n).data;
  let gray = '';
  for (let i = 0; i < px.length; i += 4) gray += String.fromCharCode((px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8);
  const r = await invoke<{ text?: string }>('plugin:ultronvoice|qr', { gray: btoa(gray), width: n });
  return r?.text ?? '';
}

// ------------------------------------------------------------------- cameras
export const ALLOW_CAMERA = (): string =>
  onWebPhone() ? 'Erlaube es in den Einstellungen deines Browsers für diese Seite und öffne die Kamera noch einmal.' : 'Erlaube es in den Android-Einstellungen unter Apps, Mein Ultron, Berechtigungen.';
export type Cam = 'back' | 'front' | 'both';

// What may stand before a German request: "hey Ultron, kannst du bitte mal …".
const BITTE = /^(?:(?:hey|ok|okay|hallo|ultron|bitte|mal|jetzt|kannst du|könntest du|würdest du|mir) )+/;
const germanWords = (said: string) =>
  said.toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim().replace(BITTE, '').replace(/ (?:bitte|mal|ultron)(?= |$)/g, '');

/** "Öffne die Kamera", "Selfiekamera", "Kamera umdrehen": the whole sentence, or null. */
function germanCamera(said: string, now: Cam): Cam | 'on' | 'off' | null {
  const s = germanWords(said);
  if (/^(?:(?:schließe?|schliesse?|beende|stoppe?) (?:die )?kameras?|(?:mach|schalte?) (?:die )?kameras? (?:aus|zu)|(?:die )?kameras? (?:aus|zu|schließen|schliessen|ausschalten|ausmachen|zumachen|beenden))$/.test(s)) return 'off';
  if (/^(?:(?:wechsle|wechsel|drehe?) (?:die )?kamera(?: um)?|(?:die )?kamera (?:wechseln|umdrehen|drehen))$/.test(s)) return now === 'back' ? 'front' : 'back';
  const m = s.match(
    /^(?:(?:öffne|starte|zeige?|nimm|benutze?|nutze?|mach|schalte?)(?: auf| zur)? |wechsle? (?:auf|zu|zur) )?(?:die )?(front ?|selfie ?|rück ?|haupt ?|hintere |vordere |beiden? )kameras?(?: (?:öffnen|starten|benutzen|nutzen|an|auf))?$/,
  );
  if (m) return /front|selfie|vordere/.test(m[1]) ? 'front' : /beide/.test(m[1]) ? 'both' : 'back';
  return /^(?:(?:öffne|starte) (?:die )?kamera|(?:mach|schalte?) (?:die )?kamera (?:an|auf|ein)|(?:die )?kamera (?:öffnen|starten|an|einschalten|anmachen|aufmachen|anschalten))$/.test(s) ? 'on' : null;
}

// A sentence with these is German: only the German rules read it ("was ist ein Humanoid" is a question).
const GERMAN = /(?<!\p{L})(?:der|die|das|den|dem|ein|eine|einen|ist|bist|sind|was|wie|wer|warum|du|ich|mir|zur|zum|zurück|über|bitte|wieder|aus|von|mit|und|zeig\p{L}*|mach\p{L}*|erklär\p{L}*|erzähl\p{L}*|such\p{L}*|kugel\p{L}*|menschen\p{L}*|menschlich\p{L}*|hologramm\p{L}*|wechsle?|wechseln|schalte?|geh|werde)(?!\p{L})/u;
const GOTO = String.raw`(?:(?:wechsle|wechsel|geh|gehe|schalte|schalt|zeige?(?: dich)?|werde|werd|verwandle dich|mach) )?(?:(?:wieder|zurück) )*(?:(?:zur|zu|auf|in|als) )?(?:(?:die|den|das|der|eine[nr]?|ein|deine[nr]?) )?`;
const END = String.raw`(?: (?:wieder|zurück))*(?: (?:an|ein|werden|wechseln|zeigen|einschalten|anschalten))?`;
const KUGEL = new RegExp(String.raw`^${GOTO}(?:rote[nr]? )?kugel(?: ?(?:modus|form|ansicht))?${END}$`, 'u');
const MENSCH = String.raw`(?:humanoide?[nr]?(?: ?(?:modus|form|gestalt))?|menschen ?(?:form|gestalt)|menschliche[nr]? (?:form|gestalt)|hologramm(?: ?modus)?)`;
const HUMANOID = new RegExp(String.raw`^${GOTO}${MENSCH}${END}$`, 'u');
const MENSCH_AUS = new RegExp(String.raw`^(?:(?:mach|schalte?) (?:(?:die|den|das) )?${MENSCH} aus|(?:(?:die|den|das) )?${MENSCH} (?:aus|ausschalten|ausmachen|beenden|schließen))$`, 'u');

/** "open the front camera", "use both cameras", "flip the camera", "exit vision": which one, or null. */
export function cameraCommand(said: string, now: Cam): Cam | 'on' | 'off' | null {
  const german = germanCamera(said, now);
  if (german) return german;
  const s = said
    .toLowerCase()
    .replace(/[^a-z ]/g, ' ')
    .replace(/\b(ultron|please|the|my|to|mode|now)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (/^(exit|close|stop|end|turn off) (vision|cameras?)$/.test(s)) return 'off';
  if (/^(flip|switch|change) cameras?$/.test(s)) return now === 'back' ? 'front' : 'back';
  const m = s.match(/^(?:(?:open|start|turn on|switch|use|show) )?(back|rear|front|selfie|both|dual) cameras?$/);
  if (m) return /front|selfie/.test(m[1]) ? 'front' : /both|dual/.test(m[1]) ? 'both' : 'back';
  return /^((open|start|turn on) (vision|camera)|vision)$/.test(s) ? 'on' : null;
}

/** "switch to humanoid", "can you change to your human form", "back to the orb": which look, or null. */
export function lookCommand(said: string): 'orb' | 'humanoid' | null {
  const de = germanWords(said);
  if (KUGEL.test(de) || MENSCH_AUS.test(de)) return 'orb';
  if (HUMANOID.test(de)) return 'humanoid';
  if (GERMAN.test(said.toLowerCase())) return null;
  const s = said
    .toLowerCase()
    .replace(/ऑर्ब|ओर्ब|और्ब|(ऑब|ओब|और|ऑफ)(?= मोड)/g, 'orb')
    .replace(/ह्यू?मै?नॉ?[^ ]*ड|होलोग्राम|इंसान(?= मोड)/g, 'humanoid')
    .replace(/मोड/g, 'mode')
    .replace(/[^a-z ]/g, ' ')
    .replace(/\b(orb|ob|humanoid)mode\b/g, '$1 mode')
    .replace(/\b(do|kar do|karo|kar|de do|ho jao|ban ?jao|jao|me|mein|main) *$/, '') // "orb mode kar do"
    .replace(/\b(humanoids|hologram|sentinel|human (oid|void|id|form|version(?! (of|for)\b)|mode|look|avatar)|(humanity|humane|human eyed|android) (mode|form|look))\b/g, 'humanoid')
    // Speech recognition writes "orb" as one of these. Only before "mode", where they mean nothing else.
    .replace(/\b(orbs|ob|o b|obi|obe|or|ore|oar|arb|orp|aub|aur|org|orbit|off|of|all|op|herb|web|ball) (mode|mod|mood|form|look)\b/g, 'orb')
    .replace(/\bback to (the )?(orbs|ob|o b|obe|arb|orp|orbit)\b/g, 'orb')
    .replace(/^\s*((ultron|please|hey|ok|okay) )*((can|could|will|would) you )?/, '');
  // A short request that names the look. Questions and jobs about it go to the AI.
  if (s.length > 70 || !/\b(humanoid|orb)\b/.test(s)) return null;
  if (/\b(what|why|how|who|when|is|are|does|do|did|explain|tell|about|search|find|play|message|send|call|write|rewrite|draw|picture|photo|video|buy|remind|remember|news|google|youtube|open the camera)\b/.test(s)) return null;
  return /\borb\b(?!.*humanoid)|\b(off|close|stop|exit|quit|leave|disable|hide|remove)\b/.test(s) ? 'orb' : 'humanoid';
}

/** The AI answers with this when it understood a wish for another look that lookCommand missed. Now and then it copies our own words from the talk so far: they count too, or it would claim a switch that didn't happen. */
export const askedLook = (reply: string): 'orb' | 'humanoid' | null => {
  const m = reply.match(
    /\[look: ?(orb|humanoid)\]|^\W*(?:back to the (?:red |neural )?(orb)\b|switching to my (humanoid) form\b|zurück zur (?:roten |neuronalen )?(kugel)(?!\p{L})|ich wechsle (?:jetzt )?(?:in|zu) meiner? (humanoide)n? (?:gestalt|form)(?!\p{L}))/iu,
  );
  if (!m) return null;
  return m[1] ? (m[1].toLowerCase() as 'orb' | 'humanoid') : m[2] || m[4] ? 'orb' : 'humanoid';
};
export const LOOK_SAID = { orb: 'Zurück zur Kugel.', humanoid: 'Ich wechsle in meine humanoide Gestalt.' };

type Msg = { role: string; content: string };
/** Standalone phone: put the camera picture into the last question (OpenAI image format). */
/** One picture is what the camera sees. A list is what the question itself says it is: pages of a book, a board. */
export type Pictures = string | string[] | null;
export function withImage(messages: Msg[], image: Pictures): object[] {
  if (!image?.length || !messages.length) return messages;
  const last = messages[messages.length - 1];
  if (Array.isArray(image)) return [...messages.slice(0, -1), { role: last.role, content: [{ type: 'text', text: last.content }, ...image.map((url) => ({ type: 'image_url', image_url: { url } }))] }];
  const text =
    `${last.content}\n\n(This picture is what my phone camera sees right now. Answer from it. Name things exactly, ` +
    'read any text, and say so if you cannot tell. If two pictures are side by side, they are my back and front cameras.)';
  return [...messages.slice(0, -1), { role: last.role, content: [{ type: 'text', text }, { type: 'image_url', image_url: { url: image } }] }];
}

/** A camera that has just opened sends black pictures first. */
export function isBlack(px: Uint8ClampedArray): boolean {
  for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] > 36) return false;
  return true;
}

/** What the phone draws: the humanoid only once it can be seen, and never over the camera's buttons. */
export const shownLook = (look: 'orb' | 'humanoid', ready: boolean, camera: boolean): 'orb' | 'humanoid' =>
  look === 'humanoid' && ready && !camera ? 'humanoid' : 'orb';
