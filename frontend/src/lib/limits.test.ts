import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiError, askedWait, counted, countsToday, pause, restsUntil, worked } from './limits';

const T = Date.parse('2026-12-29T12:00:00Z');
const MIN = 60_000;
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
});

describe('free limits', () => {
  it('waits as long as the service says, and comes back by itself', () => {
    pause('Groq a', new AiError(429, '37'), T);
    expect(restsUntil('Groq a', T)).toBe(T + 37_000);
    expect(restsUntil('Groq a', T + 38_000)).toBe(0);
    expect(restsUntil('Groq b', T)).toBe(0); // another model has its own limit
  });

  it('waits longer each time when the service says nothing, and starts over after an answer', () => {
    const waits = [1, 2, 3].map(() => (pause('N x', new AiError(429), T), (restsUntil('N x', T) - T) / MIN));
    expect(waits).toEqual([1, 2, 4]);
    for (let i = 0; i < 9; i++) pause('N x', new AiError(402), T);
    expect(restsUntil('N x', T) - T).toBe(60 * MIN);
    worked('N x');
    pause('N x', new AiError(429), T);
    expect(restsUntil('N x', T) - T).toBe(MIN);
  });

  it('believes Google’s daily limit, not its "try again in 30 s"', () => {
    const e = new AiError(429, '', '{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier","retryDelay":"30s"}');
    expect(askedWait(e, T)).toBe(20 * 60 * MIN); // noon in London is 4 in the morning in California
    expect(askedWait(new AiError(429, '', '"retryDelay": "30s"'), T)).toBe(30_000);
  });

  it('never rests for more than a day, and an unreadable store is no problem', () => {
    pause('O x', new AiError(429, '99999999'), T);
    expect(restsUntil('O x', T) - T).toBe(24 * 60 * MIN);
    expect(restsUntil('O x', T - 48 * 60 * MIN)).toBe(0); // the clock was set back
    localStorage.setItem('ultron.ai.pauses', '{broken');
    expect(restsUntil('O x', T)).toBe(0);
  });

  it('counts requests per provider, for today only', () => {
    counted('Google', 1, T);
    counted('Google', 2, T);
    counted('Groq', 0, T);
    expect(countsToday(T)).toEqual({ Google: 3 });
    expect(countsToday(T + 24 * 60 * MIN)).toEqual({});
  });
});
