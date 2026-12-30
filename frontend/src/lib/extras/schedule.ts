/** A notification every day at a time you chose (RemindPlugin.kt). A tap opens Ultron, and he starts (remind.ts). */
import { invoke } from '@tauri-apps/api/core';

export type Daily = 'morning' | 'evening';
const KEY = 'ultron.phone.daily';
const WORDS: Record<Daily, [title: string, text: string]> = {
  morning: ['Guten Morgen', 'Tippe hier für dein Morgenbriefing.'],
  evening: ['Wie war dein Tag?', 'Tippe hier für den Abend-Check.'],
};
export type Times = Partial<Record<Daily, string>>; // "07:30"; not there: off

export function dailyTimes(): Times {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) || '{}');
    return Object.fromEntries(Object.entries(t ?? {}).filter(([k, v]) => k in WORDS && typeof v === 'string' && /^\d\d:\d\d$/.test(v)));
  } catch {
    return {};
  }
}

/** null: off. Asks for the permission to notify if it is missing. false: Android didn't allow it, then nothing changed. */
export async function setDaily(id: Daily, at: string | null): Promise<boolean> {
  const { [id]: _, ...rest } = dailyTimes();
  try {
    if (at) {
      const [hour, minute] = at.split(':').map(Number);
      const [title, text] = WORDS[id];
      if ((await invoke<{ state: string }>('plugin:ultronremind|schedule', { id, hour, minute, title, text })).state !== 'done') return false;
    } else await invoke('plugin:ultronremind|unschedule', { id });
  } catch {
    return false;
  }
  localStorage.setItem(KEY, JSON.stringify(at ? { ...rest, [id]: at } : rest));
  return true;
}
