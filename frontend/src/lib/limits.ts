/**
 * Free limits: an AI that says "enough for now" rests, the next one answers, and it comes back by itself.
 * Also how many requests went to whom today. Both stay on the tablet; no question is stored here.
 */
const PAUSES = 'ultron.ai.pauses';
const COUNTS = 'ultron.ai.counts';
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

type Pause = { until: number; strikes: number };

function read<T extends object>(key: string): Partial<T> {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
const write = (key: string, value: object) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full: only the counter or the rest is lost */
  }
};

/** What an AI service answered instead of words. `message` is only the status, so it is safe to show and log. */
export class AiError extends Error {
  constructor(readonly status: number, readonly retryAfter = '', readonly body = '') {
    super(String(status));
  }
}

/** Midnight in California, when Google's free day starts again. */
function pacificMidnight(now: number): number {
  const at = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now).map((p) => [p.type, Number(p.value)]));
  return now + DAY - (at.hour * 60 + at.minute) * MIN;
}

/** How long it asks us to wait, in ms, or null when it doesn't say. */
export function askedWait(e: AiError, now = Date.now()): number | null {
  // Google names the limit: the daily one also comes with a "try again in 30 s" that isn't true.
  if (/PerDay/i.test(e.body)) return pacificMidnight(now) - now;
  const secs = Number(e.retryAfter);
  if (e.retryAfter && Number.isFinite(secs)) return secs * 1000;
  const date = Date.parse(e.retryAfter);
  if (e.retryAfter && Number.isFinite(date)) return date - now;
  const reset = e.body.match(/X-RateLimit-Reset"?\s*:\s*"?(\d{13})/i); // OpenRouter, inside its error
  if (reset) return Number(reset[1]) - now;
  const delay = e.body.match(/"retryDelay"\s*:\s*"([\d.]+)s"/);
  return delay ? Number(delay[1]) * 1000 : null;
}

/** Let this one rest. Without a time from the service: a minute, then twice as long each time, up to an hour. */
export function pause(id: string, e: AiError | 'slow', now = Date.now()): void {
  const all = read<Record<string, Pause>>(PAUSES) as Record<string, Pause>;
  const strikes = (all[id]?.strikes ?? 0) + 1;
  const limit = e !== 'slow' && (e.status === 429 || e.status === 402);
  const wait = (limit ? askedWait(e as AiError, now) : null) ?? (limit ? Math.min(60, 2 ** (strikes - 1)) * MIN : MIN);
  write(PAUSES, { ...all, [id]: { until: now + Math.min(DAY, Math.max(1000, wait)), strikes } });
}

/** It answered: the next refusal starts from the beginning. */
export function worked(id: string): void {
  const all = read<Record<string, Pause>>(PAUSES);
  if (!all[id]) return;
  delete all[id];
  write(PAUSES, all);
}

/** When it may be asked again, 0 for now. */
export function restsUntil(id: string, now = Date.now()): number {
  const until = read<Record<string, Pause>>(PAUSES)[id]?.until ?? 0;
  // A clock that was set back must not lock an AI out for ever.
  return until > now && until - now <= DAY + MIN ? until : 0;
}

/** Your key was changed, or you want to try at once. */
export const wakeAll = (): void => localStorage.removeItem(PAUSES);

const today = (now: number) => new Date(now).toLocaleDateString('sv-SE'); // 2026-12-29, in local time

export function counted(name: string, times = 1, now = Date.now()): void {
  if (times <= 0) return;
  const n = countsToday(now);
  write(COUNTS, { day: today(now), n: { ...n, [name]: (n[name] ?? 0) + times } });
}

/** Requests sent today, by provider name: also the ones that were refused, as they count there too. */
export function countsToday(now = Date.now()): Record<string, number> {
  const c = read<{ day: string; n: Record<string, number> }>(COUNTS);
  return c.day === today(now) && c.n ? c.n : {};
}

/** "14:30", or "morgen 09:00". */
export function clockOf(at: number, now = Date.now()): string {
  const time = new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return today(at) === today(now) ? time : `morgen ${time}`;
}
