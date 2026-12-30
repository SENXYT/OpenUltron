import { DEVICE } from './device';
import type { Command } from './commands';

// Done without opening anything: works from behind another app too.
const QUIET = ['volume', 'louder', 'quieter', 'torch', 'battery', 'play', 'pause', 'next', 'previous', 'toofar'];
// Handed to the clock app.
const CLOCK = ['alarm', 'timer', 'remindat', 'remindin'];
/** What Ultron still does while the tablet is locked: nothing that shows, tells or opens something of yours. */
const HARMLESS = new Set([...QUIET, ...CLOCK]);
export const worksLocked = (c: Command): boolean => HARMLESS.has(c.action);
/** Opens another app, which Android silently refuses from behind without "Über anderen Apps einblenden". */
export const needsFront = (c: Command): boolean => !QUIET.includes(c.action);
/** The clock app sits behind the lock: whether it took the alarm can't be seen from here. */
export const unsure = (c: Command): string => (CLOCK.includes(c.action) ? ` Das ${DEVICE} ist gesperrt, deshalb konnte ich es nicht prüfen. Sieh zur Sicherheit in der Uhr nach.` : '');
export const NOT_BEHIND = 'Das geht aus dem Hintergrund erst, wenn du „Über anderen Apps einblenden“ erlaubst: Einstellungen, Hintergrund.';
export const UNLOCK = `Entsperre zuerst das ${DEVICE}, dann mache ich das.`;
