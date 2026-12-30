/**
 * Lernzeit: 25 minutes of work, 5 of rest, and again. Android rings at each change (alerts.ts, Remind.kt), and says so when
 * you open an app that would keep you from it. The minutes you worked are kept for the look back at the week.
 */
import { invoke } from '@tauri-apps/api/core';
import { onNativePhone } from '../phone';
import { fullName, isSubject } from '../school/plan';
import type { Alert } from './alerts';
import { shelf, tellKept } from './keep';
import { stamp } from './tasks';
import { bare, type Answer, type Extra } from './types';

export type Focus = { start: number; work: number; rest: number; rounds: number; subject?: string }; // minutes
export type Phase = { kind: 'work' | 'rest'; from: number; to: number; round: number };
export type Study = { id: string; day: string; minutes: number; subject?: string; edited?: number };
export const studyShelf = shelf<Study>('ultron.phone.study', (s) => typeof s.day === 'string' && typeof s.minutes === 'number');
const KEY = 'ultron.phone.focus';
const MIN = 60_000;

export function phases(f: Focus): Phase[] {
  const out: Phase[] = [];
  let at = f.start;
  for (let round = 1; round <= f.rounds; round++) {
    out.push({ kind: 'work', from: at, to: (at += f.work * MIN), round });
    if (round < f.rounds) out.push({ kind: 'rest', from: at, to: (at += f.rest * MIN), round });
  }
  return out;
}
const whole = (x: unknown, most: number) => typeof x === 'number' && x >= 1 && x <= most;
function stored(): Focus | null {
  try {
    const f = JSON.parse(localStorage.getItem(KEY) || 'null') as Focus | null;
    return f && typeof f.start === 'number' && whole(f.work, 180) && whole(f.rest, 60) && whole(f.rounds, 12) ? f : null;
  } catch {
    return null;
  }
}
const worked = (f: Focus, until: number) => Math.round(phases(f).filter((p) => p.kind === 'work').reduce((sum, p) => sum + Math.max(0, Math.min(p.to, until) - p.from), 0) / MIN);
/** Puts the minutes away and forgets the clock. */
function close(f: Focus, until: number): number {
  const minutes = worked(f, until);
  localStorage.removeItem(KEY);
  // By its start: the same one is never kept twice.
  if (minutes > 0) studyShelf.save([...studyShelf.read().filter((s) => s.id !== `f${f.start}`), { id: `f${f.start}`, day: stamp(new Date(f.start), false), minutes, ...(f.subject && { subject: f.subject }) }]);
  return minutes;
}
/** What runs now. One that ended while the app was closed is put away. */
export function focus(now = Date.now()): Focus | null {
  const f = stored();
  if (!f) return null;
  if (now < phases(f)[phases(f).length - 1].to) return f;
  close(f, now);
  return null;
}
export const phase = (f: Focus, now = Date.now()): Phase | null => phases(f).find((p) => now < p.to) ?? null;

export async function startFocus(o: Partial<Omit<Focus, 'start'>> = {}, now = Date.now()): Promise<Focus> {
  const old = focus(now);
  if (old) close(old, now);
  const work = Math.min(180, Math.max(5, o.work ?? 25));
  const f: Focus = { start: now, work, rest: Math.min(60, Math.max(1, o.rest ?? (work >= 45 ? 10 : 5))), rounds: Math.min(12, Math.max(1, o.rounds ?? 4)), ...(o.subject && { subject: o.subject }) };
  localStorage.setItem(KEY, JSON.stringify(f));
  await watch(f);
  tellKept();
  return f;
}
/** The minutes you worked, null when nothing ran. */
export async function stopFocus(now = Date.now()): Promise<number | null> {
  const f = focus(now);
  await watch(null);
  if (!f) return null;
  const minutes = close(f, now);
  tellKept();
  return minutes;
}

// ----------------------------------------------------------------- what keeps you from it
export const APPS: [name: string, pkgs: string[], at_first: boolean][] = [
  ['TikTok', ['com.zhiliaoapp.musically', 'com.ss.android.ugc.trill'], true],
  ['Instagram', ['com.instagram.android'], true],
  ['Snapchat', ['com.snapchat.android'], true],
  ['YouTube', ['com.google.android.youtube'], false],
  ['WhatsApp', ['com.whatsapp'], false],
  ['Netflix', ['com.netflix.mediaclient'], false],
  ['Twitch', ['tv.twitch.android.app'], false],
  ['X', ['com.twitter.android'], false],
  ['Reddit', ['com.reddit.frontpage'], false],
  ['Discord', ['com.discord'], false],
];
const APPS_KEY = 'ultron.phone.focus.apps';
export function distractions(): string[] {
  try {
    const l = JSON.parse(localStorage.getItem(APPS_KEY) || 'null');
    if (Array.isArray(l)) return l.filter((n) => APPS.some(([name]) => name === n));
  } catch { /* as at first */ }
  return APPS.filter(([, , on]) => on).map(([name]) => name);
}
export async function setDistractions(names: string[]): Promise<void> {
  localStorage.setItem(APPS_KEY, JSON.stringify(names));
  const f = focus();
  if (f) await watch(f);
}
/** Tells Android when you work and which apps you wanted to leave alone. */
async function watch(f: Focus | null): Promise<void> {
  if (!onNativePhone()) return;
  const on = distractions();
  const times = f ? phases(f).filter((p) => p.kind === 'work').flatMap((p) => [p.from, p.to]) : [];
  await invoke('plugin:ultronremind|focus', { times, apps: APPS.filter(([name]) => on.includes(name)).flatMap(([, pkgs]) => pkgs) }).catch(() => undefined);
}

/** The changes to come, for Android to ring. */
export function focusAlerts(now = Date.now()): Alert[] {
  const f = focus(now);
  if (!f) return [];
  const all = phases(f);
  return all.map((p, i): Alert => {
    const next = all[i + 1];
    const id = `f:${f.start}:${i}`;
    if (!next) return { id, at: p.to, title: 'Geschafft!', text: `Du hast ${f.work * f.rounds} Minuten gelernt.`, page: 'focus' };
    return next.kind === 'rest'
      ? { id, at: p.to, title: 'Pause', text: `${f.rest} Minuten. Steh kurz auf und trink etwas.`, page: 'focus' }
      : { id, at: p.to, title: 'Weiter geht’s', text: `Runde ${next.round} von ${f.rounds}, ${f.work} Minuten.`, page: 'focus' };
  }).filter((a) => a.at > now);
}

// ----------------------------------------------------------------------------- by voice
const NAME = String.raw`(?:lernzeit|lern-?timer|lernphase|pomodoro(?:[- ]?timer)?|fokus(?:zeit|timer)?)`;
const START = new RegExp(String.raw`^(?:(?:starte?|beginne?|mach|mache|stell|stelle) (?:(?:mir|mal|bitte|jetzt|die|eine?n?) )*${NAME}|${NAME}(?: (?:starten|an|beginnen|los))?|ich (?:will|möchte|fang\p{L}*) jetzt (?:an zu )?lernen|ich lerne jetzt)(?!\p{L})(.*)$`, 'iu');
const STOP = new RegExp(String.raw`^(?:(?:beende?|stoppe?|brich) (?:(?:die|meine|den) )*${NAME}(?: ab)?|${NAME} (?:beenden|stoppen?|aus|abbrechen|ende|fertig)|ich bin fertig mit (?:dem )?lernen)$`, 'iu');
const LEFT = new RegExp(String.raw`^wie lange (?:(?:geht|läuft|dauert|muss|soll) )?(?:(?:ich|noch|die|meine) )*(?:${NAME}|lernen)(?: noch)?$|^wann (?:ist|kommt|habe ich) (?:(?:die|meine|nächste) )*pause$`, 'iu');
const MINUTES = /(\d{1,3}) ?(?:min\p{L}*)?(?: ?(?:\/|und|mit|zu|,) ?(\d{1,2}) ?(?:min\p{L}*)?(?: pause)?)?/iu;

export function readFocus(said: string): Partial<Omit<Focus, 'start'>> | null {
  const m = bare(said).match(START);
  if (!m) return null;
  let rest = m[1].trim();
  const o: Partial<Omit<Focus, 'start'>> = {};
  rest = rest.replace(/(?:mit )?(\d{1,2}) (?:runden|mal)(?!\p{L})/iu, (_, n: string) => ((o.rounds = Number(n)), ''));
  const t = rest.match(MINUTES);
  if (t) {
    o.work = Number(t[1]);
    if (t[2]) o.rest = Number(t[2]);
    else if (!o.rounds) o.rounds = 1; // "Lernzeit 40 Minuten": just these
    rest = rest.replace(t[0], '');
  }
  const subject = rest.replace(/^[\s,]*(?:(?:für|in|zu|von|mit|über|auf|an|das|die|den|fach|lang) ?)*/iu, '').trim();
  if (!subject) return o;
  if (!isSubject(subject)) return null; // "ich lerne jetzt Gitarre spielen": just talk
  return { ...o, subject: fullName(subject) };
}
const own = (said: string): Answer => ({ said, own: true });
const min = (ms: number) => Math.max(1, Math.ceil(ms / MIN));
const minutes = (n: number) => (n === 1 ? 'eine Minute' : `${n} Minuten`);
export function sayLeft(now = Date.now()): string {
  const f = focus(now);
  const p = f && phase(f, now);
  if (!f || !p) return 'Gerade läuft keine Lernzeit. Sag „Starte die Lernzeit“.';
  const left = minutes(min(p.to - now));
  return p.kind === 'work' ? `Noch ${left}${p.round < f.rounds ? ', dann ist Pause' : ', dann bist du fertig'}. Runde ${p.round} von ${f.rounds}.` : `Noch ${left} Pause.`;
}

export const focusTime: Extra = {
  hears: (said) => STOP.test(bare(said)) || LEFT.test(bare(said)) || !!readFocus(said),
  async answer(said, ctx) {
    const q = bare(said);
    if (STOP.test(q)) {
      const n = await stopFocus();
      return own(n === null ? 'Gerade läuft keine Lernzeit.' : n ? `Okay, Schluss. Du hast ${minutes(n)} gelernt.` : 'Okay, die Lernzeit ist aus.');
    }
    if (LEFT.test(q)) return own(sayLeft());
    const o = readFocus(said);
    if (!o) return null;
    const f = await startFocus(o);
    ctx.show('focus');
    const how = f.rounds > 1 ? `${f.work} Minuten lernen, ${f.rest} Minuten Pause, ${f.rounds} Runden` : minutes(f.work);
    return own(`Los geht’s${f.subject ? ` mit ${f.subject}` : ''}: ${how}. Ich sage dir Bescheid.`);
  },
};
