// Sentences a review found going the wrong way. Each has cost privacy, or did something nobody asked for.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { answer } from './brain';
import { parseCommand } from './commands';
import { isYes, noticeAsk } from './notices';
import { memoryCommand, memoryHits } from './skills';

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
});
afterEach(() => void vi.useRealTimers());

it('finds the memory a question is about, however it is asked', () => {
  memoryCommand('Merk dir, dass Anna schwanger ist');
  memoryCommand('Merk dir, dass ich auf Ebene 3 parke');
  memoryCommand('Merk dir, dass Max am 4. Mai Geburtstag hat');
  for (const s of ['Ist Anna schwanger', 'Auf welcher Ebene parke ich', 'Sag mir, wo ich parke', 'Weißt du noch, wo ich parke', 'Wann hat Max Geburtstag'])
    expect(memoryHits(s), s).toHaveLength(1);
  for (const s of ['Wie wird das Wetter', 'Was ist die Hauptstadt von Peru', 'Wer hat das Telefon erfunden']) expect(memoryHits(s), s).toHaveLength(0);
  expect(memoryCommand('Vergiss, wo ich parke')).toMatch(/vergess/i);
  expect(memoryHits('Wo parke ich')).toHaveLength(0);
});

it('does not take a question for a command', () => {
  for (const s of ['Wie kann ich ein Video abspielen', 'Kann man Blu-rays abspielen', 'Spiele für Kinder ab 3 Jahren', 'Spiel des Jahres 2025']) expect(parseCommand(s), s).toBeNull();
  for (const s of ['Was hat Goethe geschrieben', 'Hat Goethe Faust geschrieben', 'Antworte ehrlich: magst du mich', 'Antworte ausführlich, warum ist der Himmel blau']) expect(noticeAsk(s), s).toBeNull();
  expect(noticeAsk('Hat Anna geschrieben')).toMatchObject({ do: 'read', from: 'Anna' });
  expect(noticeAsk('Was hat mir Anna geschrieben')).toMatchObject({ do: 'read', from: 'Anna' });
  expect(noticeAsk('Antworte Anna: bin gleich da')).toMatchObject({ do: 'reply', to: 'Anna' });
});

it('takes only a clear yes', () => {
  for (const s of ['', 'Ultron', 'Ultron?']) expect(isYes(s), s).toBe(false);
});

it('gives up on an answer that stands still in the middle', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async (_: string, o: RequestInit) => new Response(new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Hallo"}}]}\n'));
      o.signal!.addEventListener('abort', () => c.error(o.signal!.reason));
    },
  })));
  const got: string[] = [];
  const all = (async () => {
    for await (const t of answer({ name: 'Google', id: 'x', key: 'k', url: 'https://generativelanguage.googleapis.com/x', body: {} }, [], null, new AbortController().signal)) got.push(t);
  })().catch((e: Error) => e.message);
  await vi.advanceTimersByTimeAsync(25_000);
  expect(await all).toBe('slow');
  expect(got).toEqual(['Hallo']);
});
