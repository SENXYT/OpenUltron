import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dropExtra, extraCommand, extraHears, extraWaits, holdExtra, listenExtras } from './index';
import { bare, type Answer, type Ctx, type Extra } from './types';

const ctx: Ctx = { own: false, signal: new AbortController().signal, ai: async () => '', gemma: async () => false, show: () => undefined };
const asks: Extra = { hears: (s) => /termin/i.test(s), answer: async () => ({ said: 'Soll ich?', next: async (s) => (/^ja/i.test(s) ? { said: 'Gemacht.' } : null) }) };
const other: Extra = { hears: (s) => /wetter/i.test(s), answer: async () => ({ said: 'Sonne.' }) };
const say = (s: string) => extraCommand(s, ctx, [asks, other]);
beforeEach(() => (dropExtra(), vi.useRealTimers()));

describe('the extras', () => {
  it('takes the first that answers, and leaves the rest to others', async () => {
    expect((await say('Wetter'))?.said).toBe('Sonne.');
    expect(await say('Hallo')).toBeNull();
    expect(await extraCommand('Wetter', ctx, [{ ...other, answer: async () => null }, other])).toEqual({ said: 'Sonne.' });
  });
  it('asks back once, and forgets the question afterwards', async () => {
    await say('Termin');
    expect(extraWaits()).toBe(true);
    expect(extraHears('ja')).toBe(true);
    expect((await say('ja'))?.said).toBe('Gemacht.');
    expect(await say('ja')).toBeNull();
  });
  it('takes no and stop as an end, and another request as another request', async () => {
    await say('Termin');
    expect((await say('nein'))?.said).toBe('Okay.');
    await say('Termin');
    expect((await say('Stopp'))?.said).toBe('Okay, ich lasse es.');
    await say('Termin');
    expect((await say('Wetter'))?.said).toBe('Sonne.');
    expect(extraWaits()).toBe(false);
  });
  it('does not wait for ever', async () => {
    vi.useFakeTimers();
    await say('Termin');
    vi.advanceTimersByTime(4 * 60_000);
    expect(extraWaits()).toBe(false);
    expect(await say('ja')).toBeNull();
  });
  it('listens and stops', () => {
    const stop = vi.fn();
    listenExtras({} as never, [{ ...other, listen: () => stop }, asks])();
    expect(stop).toHaveBeenCalledOnce();
    holdExtra({ said: '?', next: async () => null } satisfies Answer);
    expect(extraWaits()).toBe(true);
  });
  it('strips the address, not the words', () => {
    expect(bare('Hey Ultron, bitte trag morgen Zahnarzt ein.')).toBe('trag morgen Zahnarzt ein');
    expect(bare('Was steht heute an?')).toBe('Was steht heute an');
  });
});
