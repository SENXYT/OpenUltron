/** Plain text from the AIs, in your order. '' when none answered. */
import { awake, gemmaState, pcKeys, race, routes } from '../brain';
import { loadLink } from '../phone';
import { step, stepFailed } from '../steps';

export async function askAi(question: string, o: { own?: boolean; image?: string | null; signal?: AbortSignal; answered?: (name: string) => void } = {}): Promise<string> {
  const image = o.image ?? null;
  let got = '';
  try {
    const ready = (await gemmaState()).state === 'ready';
    const ais = o.own ? (ready ? [{ name: 'Gemma' as const }] : []) : awake(routes(loadLink(), pcKeys(), [], image, ready, { temperature: 0.6, max_tokens: 1500 }, false, true));
    for await (const said of race(ais, { ask: () => [{ role: 'user', content: question }], image, signal: o.signal ?? new AbortController().signal, hedge: 5000, asked: (r) => step(r.name === 'Gemma' ? 'Gemma denkt nach' : `Ich frage ${r.name}`), failed: (r) => stepFailed(`Ich frage ${r.name}`, `${r.name} antwortet nicht`) })) {
      o.answered?.(said.route.name);
      got += said.text;
    }
  } catch {
    return o.signal?.aborted ? '' : got; // half an answer is better than none
  }
  return got;
}
