/** Plain text from the AIs, in your order. '' when none answered. */
import { awake, gemmaState, pcKeys, race, routes, why } from '../brain';
import { loadLink, type Pictures } from '../phone';
import { step, stepFailed } from '../steps';

/** Some models take no more pictures at once. */
export const MOST_PICTURES = 5;
const KEYS = 'Einstellungen, KI und Schlüssel';

type Ask = { own?: boolean; image?: Pictures; smart?: boolean; signal?: AbortSignal; answered?: (name: string) => void; failed?: (why: string) => void };
export async function askAi(question: string, o: Ask = {}): Promise<string> {
  const image = o.image ?? null;
  const many = Array.isArray(image) ? image.length : 0;
  if (many > MOST_PICTURES) return o.failed?.(`Mehr als ${MOST_PICTURES} Bilder gehen nicht auf einmal.`), '';
  let got = '';
  let reason = '';
  try {
    const ready = (await gemmaState()).state === 'ready';
    const gemma = ready && many < 2; // it sees one picture at a time, and must not answer from the first alone
    const more = o.smart ? { temperature: 0.3, max_tokens: 5000 } : { temperature: 0.6, max_tokens: 1500 };
    const ais = o.own ? (gemma ? [{ name: 'Gemma' as const }] : []) : awake(routes(loadLink(), pcKeys(), [], image, gemma, more, false, true));
    if (!ais.length)
      reason = o.own ? (ready ? 'Dieser Chat ist privat, deshalb darf nur Gemma helfen. Gemma kann aber nur ein Bild auf einmal ansehen.' : `Das ist privat, deshalb darf nur Gemma helfen. Gemma ist noch nicht auf dem Gerät: ${KEYS}.`)
        : image?.length ? `Zum Ansehen von Bildern brauche ich einen kostenlosen Google-Schlüssel: ${KEYS}.` : `Ich habe noch keine KI, die ich fragen kann: ${KEYS}.`;
    for await (const said of race(ais, {
      ask: () => [{ role: 'user', content: question }], image, signal: o.signal ?? new AbortController().signal,
      ...(o.smart ? { hedge: 30_000, patience: 60_000 } : { hedge: 5000 }), // with pages to read it thinks for long before the first word
      asked: (r) => step(r.name === 'Gemma' ? 'Gemma denkt nach' : `Ich frage ${r.name}`),
      failed: (r, e) => {
        reason ||= e ? why(r.name, e).replace('Ich versuche es später von selbst wieder.', 'Versuch es später noch einmal.') : // one question isn't asked again by itself
          `${r.name} hat nichts geantwortet.`;
        stepFailed(`Ich frage ${r.name}`, `${r.name} antwortet nicht`);
      },
    })) {
      o.answered?.(said.route.name);
      got += said.text;
    }
  } catch {
    if (o.signal?.aborted) return '';
    // else: half an answer is better than none
  }
  if (reason && image?.length && !o.own && !loadLink().google && !pcKeys().google && !/Google-Schlüssel/.test(reason)) reason += ` Bilder versteht Google am besten, der Schlüssel dafür ist kostenlos: ${KEYS}.`;
  if (!got.trim() && !o.signal?.aborted) o.failed?.(!o.own && navigator.onLine === false ? 'Gerade ist kein Internet da.' : reason || 'Gerade hat keine KI geantwortet. Versuch es gleich noch einmal.');
  return got;
}
