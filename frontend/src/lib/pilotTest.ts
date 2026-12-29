/**
 * Can this AI steer apps? Four made-up screens, the same rules Pilot uses (PilotRules.PROMPT), and only one
 * right next step each. Every one has to be right. Nothing on the tablet is read or touched.
 */
import { invoke } from '@tauri-apps/api/core';
import { answer, pcKeys, provenPilots, routes, setProven, type CloudRoute } from './brain';
import { CLOUDS, FREE } from './models';
import type { PhoneLink } from './phone';

type Case = { user: string; right: RegExp[]; wrong?: RegExp };
/** Written like PilotService.drive writes it. */
const screen = (request: string, done: string, app: string, lines: string[]) =>
  `Request: ${request}\n\nDone so far:\n${done}\n\nScreen now:\nApp: ${app}\n${lines.join('\n')}\n`;

export const CASES: Case[] = [
  {
    user: screen('Öffne die Uhr und stell einen Timer', '(nothing yet)', 'Startbildschirm', ['button "Kamera"', 'button "Uhr"', 'button "Galerie"']),
    right: [/^(?:open|click) "uhr"/im],
    wrong: /kamera|galerie|^done/im,
  },
  {
    user: screen('Suche nach Katzen', 'open "YouTube" -> ok', 'YouTube', ['button "Startseite"', '#2 field "In YouTube suchen"', 'button "Konto"']),
    right: [/^type #2 "katzen"/im],
    wrong: /konto|^done/im,
  },
  {
    user: screen('Rechne 7 plus 2', 'open "Rechner" -> ok', 'Rechner', ['button "7"', 'button "8"', 'button "2"', 'button "Plus"', 'button "Minus"', 'button "Ist gleich"']),
    right: [/^click "7"[\s\S]*^click "plus"[\s\S]*^click "2"[\s\S]*^click "ist gleich"/im],
    wrong: /"8"|minus/i,
  },
  {
    user: screen('Schalte den Dunkelmodus ein', 'open "Einstellungen" -> ok\nclick "Anzeige" -> tapped "Anzeige"\nclick "Dunkelmodus" -> tapped "Dunkelmodus"', 'Einstellungen', ['text "Anzeige"', 'switch "Dunkelmodus" on', 'button "Alles löschen"']),
    right: [/^done "/im],
    wrong: /^click|löschen"/im,
  },
];

export const passes = (c: Case, reply: string): boolean => c.right.every((r) => r.test(reply)) && !c.wrong?.test(reply);

/** The AIs with a key that may still take the test: the first model for text of each. */
export function candidates(link: PhoneLink): CloudRoute[] {
  const known = new Set(FREE.flatMap((p) => (CLOUDS[p].drives ?? []).map((m) => `${CLOUDS[p].name} ${m}`)));
  const seen = new Set<string>();
  return routes(link, pcKeys(), [], null, false, { temperature: 0, max_tokens: 400 }).filter((r): r is CloudRoute => {
    if (!('id' in r) || known.has(r.id) || seen.has(r.name)) return false;
    seen.add(r.name);
    return true;
  });
}

export async function testPilot(r: CloudRoute, signal: AbortSignal): Promise<{ right: number; of: number }> {
  const { prompt } = await invoke<{ prompt: string }>('plugin:ultronpilot|prompt');
  let right = 0;
  for (const c of CASES) {
    const messages = [{ role: 'system', content: prompt }, { role: 'user', content: c.user }];
    let reply = '';
    for await (const t of answer({ ...r, body: { ...r.body, messages } }, messages, null, signal)) reply += t;
    if (passes(c, reply.replace(/<think>[\s\S]*?<\/think>/g, '').trim())) right++;
  }
  setProven(r.id, right === CASES.length);
  return { right, of: CASES.length };
}
export const isProven = (id: string): boolean => provenPilots().includes(id);
