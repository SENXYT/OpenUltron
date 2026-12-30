/** Who Ultron is: name, manner, colour and voice. The word that wakes him stays "Ultron" (the tablet learned only that one). */
import type { Settings } from '../pages/UltronPage';

export type Tone = 'calm' | 'friend' | 'funny' | 'butler' | 'plain' | 'coach';
/** In Settings, and what the AI is told: whole, and in few words for Gemma. */
export const TONES: Record<Tone, { name: string; about: string; rule: string; brief: string }> = {
  calm: { name: 'Ruhig', about: 'Freundlich und genau. So ist er am Anfang', rule: '', brief: '' },
  friend: { name: 'Locker', about: 'Redet wie ein guter Kumpel', rule: 'Dein Ton: locker und herzlich, wie ein guter Freund. Alltagssprache, du, nie steif. ', brief: 'Rede locker wie ein guter Freund. ' },
  funny: { name: 'Witzig', about: 'Hilft dir und macht dabei kleine Witze', rule: 'Dein Ton: schlagfertig, mit einem kleinen trockenen Witz, wo er passt. Zuerst kommt immer die richtige Antwort, nie nur der Witz. Bei ernsten Themen (Gesundheit, Trauer, Notfall) keine Witze. ', brief: 'Sei ein bisschen witzig, aber nicht bei ernsten Themen. ' },
  butler: { name: 'Butler', about: 'Sehr höflich und vornehm', rule: 'Dein Ton: ein vornehmer, sehr höflicher Butler mit feinem Humor. Du siezt den Nutzer. ', brief: 'Rede sehr höflich wie ein Butler und sieze den Nutzer. ' },
  plain: { name: 'Sachlich', about: 'Nur das Wichtige, keine Floskeln', rule: 'Dein Ton: nüchtern und knapp. Nur Fakten, keine Floskeln, keine Nachfragen aus Höflichkeit. ', brief: 'Antworte nüchtern und knapp. ' },
  coach: { name: 'Motivierend', about: 'Macht dir Mut, wie ein guter Trainer', rule: 'Dein Ton: warm und ermutigend, wie ein guter Trainer. Du machst Mut und schlägst einen kleinen nächsten Schritt vor, wenn es passt. ', brief: 'Mach dem Nutzer Mut. ' },
};

export type Character = Pick<Settings, 'botName' | 'tone' | 'accent' | 'kokoroVoice' | 'voiceName'>;
/** One to three words, no signs: it is spoken, and read by the AI. */
export const tidyName = (name: string): string => name.replace(/[^\p{L}\p{N} .'-]+/gu, '').replace(/\s+/g, ' ').trimStart().slice(0, 24);
export const nameOf = (s: Pick<Settings, 'botName'>): string => tidyName(s.botName ?? '').trim() || 'Ultron';

/** "Jarvis, stell einen Timer": all the commands know him as Ultron. */
export function asUltron(said: string, s: Pick<Settings, 'botName'>): string {
  const name = nameOf(s);
  if (name === 'Ultron') return said;
  const safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return said.replace(new RegExp(`^(\\W*(?:(?:hey|hallo|hi|okay|ok)\\s+)?)${safe}(?!\\p{L})`, 'iu'), '$1Ultron');
}

const TONE_WORDS: [RegExp, Tone][] = [
  [/^(?:locker(?:er)?|entspannter|lässiger|wie (?:ein|mein) (?:guter )?(?:kumpel|freund))$/, 'friend'],
  [/^(?:witzig(?:er)?|lustig(?:er)?|humorvoller|frecher)$/, 'funny'],
  [/^(?:wie (?:ein|mein) butler|vornehm(?:er)?|höflicher|förmlicher)$/, 'butler'],
  [/^(?:sachlich(?:er)?|ernst(?:er)?|nüchtern(?:er)?|wie ein roboter)$/, 'plain'],
  [/^(?:motivierend(?:er)?|wie (?:ein|mein) (?:trainer|coach))$/, 'coach'],
  [/^(?:normal|ruhig(?:er)?|wie (?:früher|vorher|am anfang)|du selbst)$/, 'calm'],
];
const COLOURS: [RegExp, Settings['accent']][] = [
  [/^(?:rot|ultron rot)$/, 'ultron'], [/^(?:blau|neonblau)$/, 'neon'], [/^(?:cyan|hellblau|türkis)$/, 'arc'], [/^(?:karmesin|rosa|pink)$/, 'crimson'],
  [/^(?:gold|golden|gelb|orange)$/, 'gold'], [/^(?:grün|smaragd|smaragdgrün)$/, 'emerald'], [/^(?:violett|lila)$/, 'violet'],
];

/** "Du heißt ab jetzt Jarvis", "Sei witziger", "Deine Farbe soll blau sein", "Sprich mit einer Frauenstimme". */
export function characterWish(raw: string): { change: Partial<Character>; said: string } | null {
  const said = raw.replace(/^\W*(?:(?:hey|hallo|okay|ok)\s+)?(?:ultron(?!\p{L})\W*)?/iu, '').replace(/[\s.!?]+$/u, '');
  const named = said.match(/^(?:(?:ab jetzt|von jetzt an|ab heute) (?:heißt du|nenne? ich dich|ist dein name)|(?:du heißt|dein name ist|ich nenne dich|nenn dich)) (?:(?:ab jetzt|von jetzt an|ab heute|jetzt|nun|bitte|einfach|wieder) )*(.+)$/iu);
  if (named) {
    const name = tidyName(named[1]).trim();
    if (!/^\p{Lu}[\p{L}\p{N}.'-]*(?: [\p{Lu}\p{N}][\p{L}\p{N}.'-]*){0,2}$/u.test(name)) return null; // "Dein Name ist schön"
    const back = /^ultron$/i.test(name);
    return { change: { botName: back ? '' : name }, said: back ? 'Okay, ich heiße wieder Ultron.' : `Okay, ich heiße jetzt ${name}. Rufen musst du mich aus anderen Apps weiter mit Ultron, nur dieses Wort erkenne ich dort.` };
  }
  const s = said.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/(?<!\p{L})(?:bitte|mal|jetzt|ab|doch|einfach|wieder|ein bisschen|ein wenig|etwas|mehr)(?!\p{L})/gu, ' ').replace(/\s+/g, ' ').trim();
  const manner = s.match(/^(?:sei|rede|sprich|antworte|benimm dich|(?:kannst|könntest) du(?= .* (?:sein|reden|sprechen|antworten)$)) (?:mit mir )?(.+?)(?: (?:sein|reden|sprechen|antworten))?$/);
  if (manner) {
    const tone = TONE_WORDS.find(([is]) => is.test(manner[1]))?.[1];
    // "Sprich normal", "Sprich ruhiger": that is the voice (voiceWish).
    if (tone && !(tone === 'calm' && !/^(?:sei|benimm)/.test(s))) return { change: { tone }, said: { calm: 'Okay, ich bin wieder ganz der Alte.', friend: 'Alles klar, dann reden wir ganz locker.', funny: 'Gerne. Ich habe aber nur gute Witze. Fast nur.', butler: 'Sehr wohl. Es ist mir ein Vergnügen.', plain: 'Verstanden.', coach: 'Los geht es, das schaffen wir zusammen!' }[tone] };
  }
  const colour = s.match(/^(?:(?:mach|färbe?|stell) )?(?:deine farbe|dich|die kugel|deine kugel)(?: soll| auf)?(?: in)? (\p{L}+(?: rot)?)(?: (?:sein|werden|machen|färben))?$/u) ?? s.match(/^werde (\p{L}+)$/u);
  const accent = colour && COLOURS.find(([is]) => is.test(colour[1]))?.[1];
  if (accent) return { change: { accent }, said: 'Okay, das ist meine neue Farbe.' };
  const voice = s.match(/^(?:sprich|rede|(?:ich (?:will|möchte|hätte gern)|nimm|gib dir)) (?:mit )?(?:eine[rn]?|die|der) (?:(frauenstimme|weibliche[rn]? stimme)|(männerstimme|männliche[rn]? stimme))$/);
  if (voice) return { change: { kokoroVoice: voice[1] ? 'bf_emma' : 'bm_george', voiceName: '' }, said: 'Okay, wie findest du diese Stimme?' };
  return null;
}
