import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ calls: [] as [string, { times: number[]; apps: string[] }][] }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (c: string, a: never) => void native.calls.push([c.split('|')[1], a]) }));
vi.mock('../phone', async (real) => ({ ...(await real<object>()), onNativePhone: () => true }));
import { focus, focusAlerts, focusTime, phase, readFocus, sayLeft, setDistractions, startFocus, stopFocus, studyShelf } from './focus';
import type { Ctx } from './types';

const kept = new Map<string, string>();
const M = 60_000, T = new Date(2027, 0, 6, 15).getTime();
beforeEach(() => {
  kept.clear();
  native.calls = [];
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
});

describe('the clock', () => {
  it('25 and 5, four times, and Android knows when', async () => {
    const f = await startFocus({}, T);
    expect(phase(f, T + 24 * M)).toMatchObject({ kind: 'work', round: 1 });
    expect(phase(f, T + 25 * M)).toMatchObject({ kind: 'rest', round: 1 });
    expect(sayLeft(T + 26 * M)).toBe('Noch 4 Minuten Pause.');
    expect(focusAlerts(T).map((a) => [(a.at - T) / M, a.title])).toEqual([[25, 'Pause'], [30, 'Weiter geht’s'], [55, 'Pause'], [60, 'Weiter geht’s'], [85, 'Pause'], [90, 'Weiter geht’s'], [115, 'Geschafft!']]);
    expect(focusAlerts(T + 86 * M)).toHaveLength(2);
    expect(native.calls[0][0]).toBe('focus');
    expect(native.calls[0][1].times).toHaveLength(8);
    expect(native.calls[0][1].apps).toContain('com.zhiliaoapp.musically');
    expect(native.calls[0][1].apps).not.toContain('com.google.android.youtube');
  });
  it('counts what you worked, not the breaks, and only once', async () => {
    await startFocus({ subject: 'Mathe' }, T);
    expect(await stopFocus(T + 40 * M)).toBe(35);
    expect(await stopFocus(T + 41 * M)).toBeNull();
    expect(native.calls[native.calls.length - 1][1].times).toEqual([]);
    expect(studyShelf.read()).toMatchObject([{ day: '2027-01-06', minutes: 35, subject: 'Mathe' }]);
  });
  it('ended while the app was closed: put away in full', async () => {
    await startFocus({ work: 30, rounds: 2 }, T);
    expect(focus(T + 500 * M)).toBeNull();
    expect(focus(T + 500 * M)).toBeNull();
    expect(studyShelf.read()).toMatchObject([{ minutes: 60 }]);
  });
  it('broken data starts nothing', () => {
    kept.set('ultron.phone.focus', '{"start":1,"work":1e9,"rest":5,"rounds":1e9}');
    expect(focus(T)).toBeNull();
  });
  it('other apps while it runs', async () => {
    await startFocus({}, Date.now());
    await setDistractions(['YouTube']);
    expect(native.calls[native.calls.length - 1][1].apps).toEqual(['com.google.android.youtube']);
  });
});

describe('by voice', () => {
  it.each([
    ['Starte die Lernzeit', {}], ['Lernzeit', {}], ['Starte bitte eine Lernzeit für Mathe', { subject: 'Mathe' }], ['Ich lerne jetzt Englisch', { subject: 'Englisch' }],
    ['Lernzeit 40 Minuten', { work: 40, rounds: 1 }], ['Starte Lernzeit 50/10', { work: 50, rest: 10 }], ['Starte einen Pomodoro-Timer', {}], ['Lernzeit mit 3 Runden', { rounds: 3 }],
    ['Starte Lernzeit 45 Minuten für Deutsch', { work: 45, rounds: 1, subject: 'Deutsch' }], ['Lernzeit starten', {}],
  ])('%s', (said, o) => expect(readFocus(said)).toEqual(o));
  it.each(['Ich lerne jetzt Gitarre spielen', 'Wie viel Lernzeit braucht man für Latein?', 'Stell einen Timer auf 10 Minuten', 'Starte die App Lernzeitplaner'])('not: %s', (said) => expect(focusTime.hears(said)).toBe(false));
  it('starts, tells and stops', async () => {
    const show = vi.fn();
    const ask = async (s: string) => (await focusTime.answer(s, { show } as unknown as Ctx))!.said;
    expect(await ask('Wie lange noch Lernzeit?')).toContain('keine Lernzeit');
    expect(await ask('Ich lerne jetzt Mathe')).toBe('Los geht’s mit Mathe: 25 Minuten lernen, 5 Minuten Pause, 4 Runden. Ich sage dir Bescheid.');
    expect(show).toHaveBeenCalledWith('focus');
    expect(await ask('Wie lange muss ich noch lernen?')).toBe('Noch 25 Minuten, dann ist Pause. Runde 1 von 4.');
    expect(await ask('Lernzeit beenden')).toBe('Okay, die Lernzeit ist aus.');
  });
});
