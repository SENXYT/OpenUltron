/**
 * The morning briefing with what is yours: today's appointments and your tasks. It hears the same sentences as the brief
 * command (commands.ts), plus two of its own, and is always read in the tablet's own voice.
 */
import { brief, briefPrefs } from '../brief';
import { parseCommand } from '../commands';
import { isSynced } from '../phone';
import { items } from './agenda';
import { noCalendar, sayDay } from './calendar';
import { sayTasks } from './tasks';
import { bare, type Extra } from './types';
import { day0 } from './when';

const MOST = 4;
const DAY = /^wie (?:sieht|schaut) (?:(?:denn|heute) )*mein (?:heutiger )?tag (?:heute )?aus$/iu;
const HELLO = /^(?:einen )?(?:schönen )?guten morgen(?: ultron)?$/iu;

/** The city asked for ('' for the last one), or null when the sentence is not for this. */
function wanted(said: string): string | null {
  const q = bare(said);
  if (DAY.test(q)) return '';
  const h = new Date().getHours();
  if (HELLO.test(q) && h >= 4 && h < 11 && briefPrefs().hello) return '';
  const c = parseCommand(said, isSynced()); // a linked PC gives its own
  return c?.action === 'brief' ? (c.text ?? '') : null;
}

/** What is still to come today. '' without any calendar: nothing is asked here. */
async function today(): Promise<string> {
  const now = new Date();
  const end = day0(now, 1);
  const list = (await items(now, end, { tasks: false })).filter((e) => e.kind !== 'lesson' && (e.start >= now.getTime() || (e.allDay && e.end > now.getTime())));
  const lessons = sayDay([], now, end, 'heute');
  const school = lessons.includes('steht nichts') ? '' : lessons;
  if (!list.length) return school || ((await noCalendar()) ? '' : 'Heute steht kein Termin mehr an.');
  let said = sayDay(list.slice(0, MOST), now, end, 'heute');
  if (list.length > MOST) said = said.replace(/^Heute hast du \d+ Termine\./, `Heute hast du noch ${list.length} Termine. Die nächsten vier:`);
  return said;
}

export const morning: Extra = {
  hears: (said) => wanted(said) !== null,
  async answer(said) {
    const city = wanted(said);
    if (city === null) return null;
    const want = briefPrefs();
    const yours = [want.events ? await today() : '', want.tasks ? sayTasks() : ''].filter(Boolean);
    return { said: await brief(city, yours), own: true };
  },
};
