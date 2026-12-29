/** Tasks you teach Ultron on the phone: you do it once, PilotService.kt does it again. No AI is involved. */
import { invoke } from '@tauri-apps/api/core';
import { errorText } from './brain';

export type Lesson = { name: string; steps: string[] };
export type Task = { do: 'learn' | 'replay' | 'unlearn'; name: string } | { do: 'list' };

export const lessons = (): Promise<Lesson[]> =>
  invoke<{ lessons: Lesson[] }>('plugin:ultronpilot|lessons').then((r) => r.lessons, () => []);
export const unlearn = (name: string) => invoke('plugin:ultronpilot|unlearn', { name }).catch(() => undefined);

const CALL = /^[^\p{L}\p{M}\p{N}]*((hey|ok|okay|hallo)[\s,]+)?(ultron[\s,.!]+)?((please|can you|could you|bitte|(kannst|könntest|würdest) du|mal)[\s,]+)*|([\s,]+(please|ultron|sir|bitte|mal))*[^\p{L}\p{M}\p{N}]*$/giu;
const plain = (s: string) => s.replace(CALL, '').trim();
const key = (s: string) => plain(s).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

const TEACH = /^(?:(?:let me|i(?:['’]ll| will| want to)) (?:teach|show) you|teach you|watch me)(?: how)?(?: to)? (.{2,60})$/iu;
const SHOW = /^let me show you (?!how )/i; // "let me show you my dog" is for the camera
const LIST = /^(?:what (?:have i taught you|tasks (?:do you know|have i taught you))|(?:show|list) (?:my |the )?(?:taught )?tasks)$/i;

// "Ich zeige dir, wie man …", "Ich bringe dir bei, … zu …", "Lass mich dir beibringen, …".
const ZEIGEN = [
  /^(?:ich (?:zeige?|will dir (?:\p{L}+ )?zeigen|möchte dir (?:\p{L}+ )?zeigen|werde dir (?:\p{L}+ )?zeigen)|lass mich dir (?:\p{L}+ )?zeigen)(?: dir)?(?: jetzt| mal)?,? wie (?:man|du|ich) (.{2,60})$/iu,
  /^ich (?:bringe?|bring) dir (?:jetzt |mal )?bei,? (?:wie (?:man|du) )?(.{2,60})$/iu,
  /^(?:lass mich dir (?:\p{L}+ )?beibringen|ich (?:will|möchte|werde) dir (?:\p{L}+ )?beibringen),? (?:wie (?:man|du) )?(.{2,60})$/iu,
];
/** "meinen Bericht zu senden" -> "meinen Bericht senden", "das abzuschicken" -> "das abschicken". */
const infinitive = (s: string) => s.replace(/ zu (\p{L}+n)$/iu, ' $1').replace(/(ab|an|auf|aus|ein|mit|vor|zu|weg|los|hoch)zu(\p{L}+n)$/iu, '$1$2');
const AUFGABEN = /^(?:was (?:habe|hab) ich dir (?:alles )?beigebracht|welche aufgaben (?:kennst du|kannst du|(?:habe|hab) ich dir beigebracht)|(?:zeig|zeige|liste)(?: mir)? (?:meine|die) beigebrachten aufgaben(?: auf| an)?)$/i;

/** What *said* asks of the taught tasks, or null when it is about something else. */
export function parseTask(said: string, known: string[]): Task | null {
  const text = plain(said);
  if (LIST.test(text) || AUFGABEN.test(text)) return { do: 'list' };
  const zeig = !/\bstimme\b/i.test(text) && ZEIGEN.map((r) => text.match(r)).find(Boolean);
  if (zeig) return { do: 'learn', name: infinitive(zeig[1].trim()) };
  const teach = !SHOW.test(text) && !/\bmy voice\b/i.test(text) && text.match(TEACH);
  if (teach) return { do: 'learn', name: teach[1].trim() };
  const find = (s: string) => known.find((n) => key(n) === key(s));
  const forget =
    text.match(/^forget (?:how to |the task )?(.+)$/i) ?? text.match(/^(?:vergiss|lösche?) (?:wie (?:man|du) |die aufgabe )?(.+)$/i) ?? text.match(/^die aufgabe (.+?) (?:vergessen|löschen)$/i);
  const gone = forget && find(forget[1]);
  if (gone) return { do: 'unlearn', name: gone };
  // Its own words, or "do …". Never something similar: the wrong task could send the wrong thing.
  const rest = text.replace(/^(?:do|run|start|repeat)(?: the task)? /i, '').replace(/^(?:mach|mache|führe?|starte|wiederhole)(?: bitte| mal)*(?: die aufgabe)? /i, '');
  const name = find(text) ?? find(rest) ?? find(rest.replace(/^die aufgabe /i, '').replace(/ (?:aus|ausführen|machen|wiederholen)$/i, ''));
  return name ? { do: 'replay', name } : null;
}

/** Does it; resolves to what Ultron says. */
export async function runTask(task: Task, known: Lesson[], signal: AbortSignal): Promise<string> {
  if (task.do === 'list')
    return known.length ? `Du hast mir beigebracht: ${known.map((l) => l.name).join(', ')}.` : 'Noch nichts. Sag „Ich zeige dir, wie man …“ und mach es einmal vor, ich schaue zu.';
  if (task.do === 'unlearn') {
    await unlearn(task.name);
    return `Vergessen: ${task.name}.`;
  }
  const halt = () => void invoke('plugin:ultronpilot|halt').catch(() => undefined);
  signal.addEventListener('abort', halt);
  try {
    return (await invoke<{ said: string }>(`plugin:ultronpilot|${task.do}`, { name: task.name })).said;
  } catch (e) {
    return errorText(e) === 'off' ? 'Pilot ist in den Android-Einstellungen unter Bedienungshilfen ausgeschaltet.' : 'Das hat nicht geklappt. Versuch es bitte noch einmal.';
  } finally {
    signal.removeEventListener('abort', halt);
  }
}
