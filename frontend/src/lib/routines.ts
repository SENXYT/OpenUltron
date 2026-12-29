/**
 * Routines: one phrase that does several instant commands.
 * "When I say movie time, volume 40, turn off the flashlight and open Netflix." Later: "Movie time."
 * Understood here without an AI. The phone can't notice by itself yet that you got home, so "when I
 * get home, …" waits for you to say "I'm home". Only what commands.ts understands can be a step.
 */
import { parseCommand, runCommand } from './commands';

export type Routine = { say: string; steps: string[] };

const ROUTINES = 'ultron.phone.routines';
const MOST = 30;
const load = (): Routine[] => {
  try {
    const kept = JSON.parse(localStorage.getItem(ROUTINES) || '[]');
    return Array.isArray(kept) ? kept.filter((r) => typeof r?.say === 'string' && Array.isArray(r.steps) && r.steps.every((s: unknown) => typeof s === 'string')) : [];
  } catch {
    return [];
  }
};
const save = (items: Routine[]) => localStorage.setItem(ROUTINES, JSON.stringify(items));

/** What was said without "hey Ultron, please", as typed. */
const clean = (s: string) =>
  s.trim().replace(/’/g, "'")
    .replace(/^(?:(?:hey|ok|okay|hallo)[\s,]+)?(?:ultron[\s,.!]+)?(?:(?:please|can you|could you|bitte|(?:kannst|könntest|würdest) du(?: mir)?)[\s,]+)*/i, '')
    .replace(/(?:[\s,]+(?:please|ultron|bitte))?[\s.!?]+$|[\s,]+(?:please|ultron|bitte)$/i, '');
/** Two ways to say or write the same phrase give the same key. */
const key = (s: string) => clean(s).toLowerCase().replace(/\bi am\b/g, "i'm").replace(/\bzuhause\b/g, 'zu hause').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

/** Moments the phone can't notice by itself yet, and what you say instead. */
const MOMENTS: [RegExp, string][] = [
  [/^(?:get|come|arrive|reach|am|'m)(?: back)? home$/i, "I'm home"],
  [/^leave(?: (?:home|the house|for work))?$/i, "I'm leaving"],
  [/^(?:get to|arrive at|reach|am at) (?:the )?(?:work|office)$/i, "I'm at work"],
  [/^(?:get (?:in|into) (?:the|my) car|start driving|drive)$/i, "I'm driving"],
  [/^(?:go to (?:bed|sleep)|am going to (?:bed|sleep))$/i, 'good night'],
  [/^(?:wake up|get up)$/i, 'good morning'],
  [/^(?:(?:wieder )?nach ?hause ?komme|heim ?komme|(?:wieder )?zu ?hause (?:bin|ankomme))$/i, 'ich bin zu Hause'],
  [/^(?:das haus verlasse|aus dem haus gehe|los ?gehe|zur arbeit gehe)$/i, 'ich gehe los'],
  [/^(?:(?:auf|bei) (?:der )?arbeit (?:bin|ankomme)|zur arbeit komme|im büro (?:bin|ankomme))$/i, 'ich bin bei der Arbeit'],
  [/^(?:ins auto (?:ein)?steige|los ?fahre|(?:auto )?fahre)$/i, 'ich fahre'],
  [/^(?:schlafen gehe|ins bett gehe|zu bett gehe)$/i, 'gute Nacht'],
  [/^(?:aufstehe|aufwache)$/i, 'guten Morgen'],
];
const CONNECTOR = /^(?:and|then|also|und|dann|danach|außerdem|,|;)$/i;
// German "when": "wenn ich …", "sobald ich …", "immer wenn ich …".
const WENN = String.raw`(?:(?:immer )?wenn|sobald|jedes ?mal(?:,)? wenn) ich `;
/** What comes before the commands in German: "…, dann mach bitte die Taschenlampe aus". */
const lead = (s: string) => s.replace(/^(?:(?:dann|soll(?:st)? du|bitte) )+/i, '');
// These put another app in front of Ultron, and Android lets nothing in the background open a second one.
const LEAVES = /^(?:open|settings|playthis|call)$/;

/**
 * The instant commands in one sentence, or null when part of it is none. Speech has no commas, so any
 * word may start the next one; the shortest reading wins ("open netflix volume 40" is two).
 */
export function splitSteps(text: string): string[] | null {
  const all = text.trim().split(/\s+/);
  if (all.length > 40) return null;
  const dead = new Set<number>();
  const from = (i: number): string[] | null => {
    while (i < all.length && CONNECTOR.test(all[i])) i++;
    if (i >= all.length) return [];
    if (dead.has(i)) return null;
    for (let j = i + 1; j <= Math.min(all.length, i + 24); j++) {
      const step = all.slice(i, j).join(' ').replace(/[,;.]+$/, '');
      const rest = parseCommand(step) && from(j);
      if (rest) return [step, ...rest];
    }
    dead.add(i);
    return null;
  };
  const steps = from(0);
  return steps?.length ? steps : null;
}

/** Parts between commas that are no command; only then can we tell which one it is. */
function wrongPart(parts: string[]): string | null {
  const wrong = parts.flatMap((x) => (splitSteps(x) ? [x] : x.split(/\s+(?:and|then|und|dann|danach)\s+/)));
  return wrong.length < 2 || !wrong.some((x) => splitSteps(x)) ? null : (wrong.find((x) => !splitSteps(x)) ?? '');
}
const commas = (s: string) => s.split(/\s*[,;]\s*(?:and |then |und |dann |danach )*/).filter(Boolean);

/** "Wenn ich Kinozeit sage, …", "…, wenn ich Kinozeit sage": the German verb closes the phrase. */
function defineGerman(text: string): { say: string; steps: string[] } | { bad: string } | null {
  let say: string, rest: string;
  let m = text.match(new RegExp(String.raw`^${WENN}["„“]?(.{2,40}?)["“”]? sage[,:]? (.+)$`, 'iu'));
  if (m) [say, rest] = [m[1], m[2]];
  else if ((m = text.match(new RegExp(String.raw`^(.+?),? ${WENN}["„“]?(.{2,40}?)["“”]? sage$`, 'iu')))) [rest, say] = [m[1], m[2]];
  else return null;
  const steps = splitSteps(lead(rest));
  if (steps) return { say, steps };
  const bad = wrongPart(commas(lead(rest)));
  return bad === null ? null : { bad };
}

/** "When I say X, do Y and Z" in its forms: the phrase and what follows it. */
function define(text: string): { say: string; steps: string[] } | { bad: string } | null {
  const german = defineGerman(text);
  if (german) return german;
  const after = text.match(/^(.+?),? when(?:ever)? i say (?:"|“)?(.{2,40}?)(?:"|”)?$/i);
  if (after && !/^when/i.test(text)) {
    const steps = splitSteps(after[1]);
    if (steps) return { say: after[2], steps };
  }
  let say: ((phrase: string) => string | null) | null = null, rest = '';
  let m = text.match(/^(?:when(?:ever)?|if|every time) i say (.+)$/i) ?? text.match(/^(?:make|create|add|set up) (?:a |an )?(?:new )?routine (?:called |named |for )?(.+)$/i);
  if (!m) m = text.match(/^(?:(?:erstelle?|lege?|mach) (?:mir )?(?:eine )?(?:neue )?|neue )routine (?:namens |mit dem namen |für )?(.+)$/i);
  const moment = (x: string) => MOMENTS.find(([r]) => r.test(x.replace(/,$/, '')))?.[1] ?? null;
  if (m) [say, rest] = [(x) => x, m[1]];
  else if ((m = text.match(/^(?:when(?:ever)?|every time) i(?: |(?='m))(.+)$/i) ?? text.match(new RegExp(`^${WENN}(.+)$`, 'iu')))) [say, rest] = [moment, m[1]];
  if (!say) return null;
  // The phrase ends at the first place where everything after it is commands.
  const all = rest.split(/\s+/);
  for (let i = 1; i <= Math.min(8, all.length - 1); i++) {
    const phrase = say(all.slice(0, i).join(' ').replace(/^["“]|["”]?[,:;]?["”]?$/g, ''));
    const steps = phrase && splitSteps(lead(all.slice(i).join(' ').replace(/^(?:to|do|that does)\s+/i, '')));
    if (phrase && steps) return { say: phrase, steps };
  }
  // With commas we can tell which part is no command. Only then: other sentences like this are for the AI.
  const parts = commas(rest);
  const phrase = say(parts[0].replace(/["“”]/g, ''));
  const bad = wrongPart(parts.slice(1));
  return !phrase || bad === null ? null : { bad };
}

const list = (steps: string[]) => (steps.length < 2 ? steps.join() : `${steps.slice(0, -1).join(', ')} und ${steps[steps.length - 1]}`);
const leaves = (step: string) => LEAVES.test(parseCommand(step)?.action ?? '');

/** Makes, runs, lists and deletes routines. What Ultron says, or null when the sentence is something else. */
export async function routineCommand(said: string, still = () => true): Promise<string | null> {
  const text = clean(said), items = load();
  const same = (phrase: string) => items.find((r) => key(r.say) === key(phrase));

  const run = same(text);
  if (run) {
    const answers: string[] = [];
    for (const step of run.steps) {
      if (!still()) break; // you spoke again or tapped stop
      const command = parseCommand(step);
      answers.push((command && (await runCommand(command))) || `Das konnte ich nicht: ${step}.`);
    }
    return answers.join(' ');
  }

  if (
    /^(?:(?:what(?:'s| are)|list|show(?: me)?|read) )?(?:all )?my routines$/i.test(text) || /^what routines (?:do i have|are there)$/i.test(text) ||
    /^(?:(?:welche|was sind|zeig(?: mir)?|liste|nenn(?: mir)?|lies(?: mir)?) )?(?:alle )?(?:meine |die )?(?:alle )?routinen(?: (?:habe ich|hab ich|gibt es|auf|vor|an))?$/i.test(text)
  )
    return items.length
      ? `Du hast ${items.length === 1 ? 'eine Routine' : `${items.length} Routinen`}: ${items.map((r) => `„${r.say}“`).join(', ')}.`
      : 'Du hast noch keine Routinen. Sag zum Beispiel: Wenn ich Kinozeit sage, Lautstärke 40 und öffne Netflix.';
  if (/^(?:delete|remove|forget) all(?: of)?(?: my)? routines$/i.test(text) || /^(?:(?:lösche?|entferne?|vergiss) alle (?:meine )?routinen|alle (?:meine )?routinen löschen)$/i.test(text)) {
    save([]);
    return items.length ? 'Erledigt. Alle deine Routinen sind weg.' : 'Du hast keine Routinen.';
  }
  let m =
    text.match(/^(?:delete|remove|forget) (?:the |my )?(?:routine (.+)|(.+?) routine)$/i) ??
    text.match(/^(?:lösche?|entferne?|vergiss) (?:die |meine )?(?:routine (.+)|(.+?)[ -]routine)$/i) ??
    text.match(/^(?:die |meine )?(?:routine (.+)|(.+?)[ -]routine) (?:löschen|entfernen)$/i);
  if (m) {
    const gone = same(m[1] ?? m[2]);
    if (!gone) return items.length ? `Ich habe keine Routine „${m[1] ?? m[2]}“. Du hast: ${items.map((r) => r.say).join(', ')}.` : 'Du hast keine Routinen.';
    save(items.filter((r) => r !== gone));
    return `Die Routine „${gone.say}“ ist gelöscht.`;
  }
  m =
    text.match(/^what (?:does|do|happens when i say|is in|'s in) (?:the |my )?(.+?)(?: routine)?(?: do)?$/i) ??
    text.match(/^was (?:macht|tut|passiert bei) (?:die |meine )?(?:routine )?(.+?)(?: routine)?$/i) ??
    text.match(/^was passiert,? wenn ich (.+?) sage$/i);
  const about = m && same(m[1]);
  if (about) return `„${about.say}“ macht Folgendes: ${list(about.steps)}.`;

  const made = define(text);
  if (!made) return null;
  if ('bad' in made) return `„${made.bad}“ kann ich noch nicht in eine Routine packen. Die Schritte sind Sofortbefehle wie „Lautstärke 40“, „Taschenlampe an“ oder „öffne Maps“.`;
  const { say } = made;
  if (key(say).length < 2 || parseCommand(say)) return `„${say}“ ist schon ein Befehl. Nimm einen anderen Satz für die Routine.`;
  const last = made.steps.filter(leaves);
  if (last.length > 1) return `Eine Routine kann nur eine App öffnen, weil Android mich anhält, sobald eine andere App vorne ist. Wähle eins davon: ${list(last)}.`;
  const steps = [...made.steps.filter((s) => !leaves(s)), ...last];
  const old = same(say);
  if (!old && items.length >= MOST) return `Du hast schon ${MOST} Routinen, mehr speichere ich nicht. Lösch erst eine.`;
  save([...items.filter((r) => r !== old), { say, steps }]);
  return `${old ? 'Geändert' : 'Gespeichert'}. „${say}“ macht Folgendes: ${list(steps)}.`;
}
