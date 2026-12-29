import type { Command } from './commands';

/** What Ultron still does while the tablet is locked: nothing that shows, tells or opens something of yours. */
const HARMLESS = new Set(['alarm', 'timer', 'remindat', 'remindin', 'toofar', 'volume', 'torch', 'battery', 'play', 'pause', 'next', 'previous']);
export const worksLocked = (c: Command): boolean => HARMLESS.has(c.action);
export const UNLOCK = 'Entsperre zuerst das Tablet, dann mache ich das.';
