/** "Ultron läuft im Hintergrund": LiveService.kt hears its name and shows the floating orb, the page does the rest. */
import { invoke } from '@tauri-apps/api/core';

export type LiveLook = 'idle' | 'listen' | 'think' | 'speak';
/** word: it heard its name. orb: you tapped the floating orb. stop: the service ended. replaced: a newer liveWoken waits instead. */
export type Woken = 'word' | 'orb' | 'stop' | 'replaced';
export type Live = {
  on: boolean; // the service runs
  wanted: boolean; // you switched it on, and not off since: then it should run
  orb: boolean; // your choice, also changed by the orb's own menu
  wordOn: boolean; // your choice
  mic: boolean; // allowed
  notes: boolean; // notifications allowed
  overlay: boolean; // "Über anderen Apps einblenden" allowed
  word: boolean; // its name can be recognised on this tablet
  locked: boolean; // the tablet is locked right now
  shown?: boolean; // Ultron itself is on the screen
};
type Choice = { orb: boolean; word: boolean };

const live = <T = void>(command: string, args?: Record<string, unknown>) => invoke<T>(`plugin:ultronlive|${command}`, args);

/** null: not in the tablet app, or it doesn't answer. */
export const liveState = (): Promise<Live | null> => live<Live>('state').catch(() => null);
/** Asks for the microphone and notifications if need be. Rejects with a sentence for you when it can't run. */
export const liveStart = (choice: Choice): Promise<Live> => live<Live>('start', choice);
export const liveStop = (): Promise<void> => live('stop');
/** Only what is given changes. orb and word are kept even while it is off. */
export const liveSet = (change: Partial<Choice> & { look?: LiveLook; step?: string }): Promise<void> => live('set', change);
/** Keeps the screen on while the service runs and Ultron or its orb is on it, not while the tablet is locked. */
export const liveAwake = (on: boolean): Promise<void> => live('awake', { on });
/** Waits, often for hours. By then the service has let go of the microphone, until liveReady. */
export const liveWoken = (): Promise<Woken> => live<{ by: Woken }>('woken').then((r) => r.by);
/** The answer is spoken: listen for its name again. */
export const liveReady = (): Promise<void> => live('ready');
/** The page wants the microphone. Resolves once the service has really let go of it, for 90 seconds or until liveReady. */
export const liveBusy = (): Promise<void> => live('busy');
export const liveAllowOrb = (): Promise<void> => live('allowOrb');
/** Brings the app to the front. */
export const liveFront = (): Promise<void> => live('front');
