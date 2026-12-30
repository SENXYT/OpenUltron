/**
 * The morning briefing with what is yours: today's appointments and your tasks. It hears the same sentences as the brief
 * command (commands.ts), plus two of its own, and is always read in the tablet's own voice.
 */
import { brief, briefPrefs } from '../brief';
import { parseCommand } from '../commands';
import { isSynced } from '../phone';
import { events, sayEvents } from './calendar';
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

/** What is still to come today. '' without the permission: nothing is asked here. */
async function today(): Promise<string> {
  const now = new Date();
  const list = await events(now, day0(now, 1));
  if (!Array.isArray(list)) return '';
  const coming = list.filter((e) => e.start >= now.getTime() || (e.allDay && e.end > now.getTime()));
  if (!coming.length) return 'Heute steht kein Termin mehr an.';
  const said = sayEvents(coming.slice(0, MOST), 'heute');
  return coming.length > MOST ? said.replace(/^Heute hast du \d+ Termine\./, `Heute hast du noch ${coming.length} Termine. Die nächsten vier:`) : said;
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
