/** WebUntis on the tablet (UntisPlugin.kt): it signs in, fetches, also in the background, and notifies. Here its data becomes what school.ts keeps. */
import { invoke } from '@tauri-apps/api/core';
import { onNativePhone } from '../phone';
import { saveSchool, school, type School } from './school';

/** at: the last time everything was fetched. again: it waits until you sign in again. notes: may Android notify. keeps: what is stored, encrypted. minutes: 0 is off. */
export type Untis = { signedIn: boolean; school: string; user: string; keeps: 'secret' | 'password' | ''; at: number; error: string; again: boolean; minutes: number; notes: boolean };
export type Found = { name: string; ort: string; server: string; school: string };

const STALE = 30 * 60_000;
const LOOK = 10 * 60_000; // the background may have fetched something while you watch

/** What goes wrong comes as a German sentence. */
async function call<T>(what: string, args: object = {}): Promise<T> {
  try {
    return await invoke<T>(`plugin:ultronuntis|${what}`, { ...args });
  } catch (e) {
    throw new Error((typeof e === 'string' ? e : (e as Error)?.message) || 'Das hat nicht geklappt. Versuch es bitte noch einmal.');
  }
}

/** null: not on the tablet. */
export const untisState = (): Promise<Untis | null> => (onNativePhone() ? call<Untis>('state').catch(() => null) : Promise.resolve(null));
export const searchSchools = (text: string): Promise<Found[]> => call<{ schools?: Found[] }>('search', { text }).then((r) => r.schools ?? []);
export const signIn = (at: Found, user: string, password: string): Promise<Untis> => call('login', { server: at.server, school: at.school, name: at.name, user, password });
/** The text of the QR code in the Untis app: Profil, Freigaben, Anzeigen. */
export const signInCode = (code: string): Promise<Untis> => call('loginQr', { code });
export async function signOut(): Promise<Untis> {
  const s = await call<Untis>('logout');
  saveSchool(null);
  return s;
}
/** Asks Android for the notifications: explain them first. */
export const allowNotes = (): Promise<unknown> => invoke('plugin:ultronremind|allow');
export const setEvery = (minutes: number): Promise<Untis> => call('interval', { minutes });

/** Takes over what was fetched last, if it is newer. */
export async function takeSchool(): Promise<void> {
  const { json } = await call<{ json?: string }>('data');
  if (!json) return;
  const got = JSON.parse(json) as School;
  const mine = school()?.at ?? 0;
  if (Array.isArray(got.lessons) && (got.at > mine || mine > Date.now() + 60_000)) saveSchool(got);
}

let running: Promise<Untis> | null = null;
/** Fetches everything now. Throws a sentence for you. */
export const syncNow = (): Promise<Untis> =>
  (running ??= call<Untis>('sync').then(async (s) => (await takeSchool(), s)).finally(() => (running = null)));

/** While the app runs: takes over what came in the background, and fetches when that is old. Returns how to stop. */
export function startSchool(): () => void {
  if (!onNativePhone()) return () => undefined;
  const look = async () => {
    if (document.hidden) return;
    await takeSchool();
    const s = await untisState();
    if (s?.signedIn && !s.again && Math.abs(Date.now() - s.at) > STALE) await syncNow();
  };
  const go = () => void look().catch(() => undefined); // the page shows what went wrong
  go();
  const id = setInterval(go, LOOK);
  document.addEventListener('visibilitychange', go);
  return () => (clearInterval(id), document.removeEventListener('visibilitychange', go));
}
