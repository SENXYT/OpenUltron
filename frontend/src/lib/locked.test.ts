import { expect, it } from 'vitest';
import { parseCommand } from './commands';
import { worksLocked } from './locked';

it('only does harmless things on a locked tablet', () => {
  const ok = (s: string) => worksLocked(parseCommand(s)!);
  for (const s of ['Stell einen Timer auf 10 Minuten', 'Wecker auf 7 Uhr', 'Taschenlampe an', 'Pause', 'Nächstes Lied']) expect(ok(s), s).toBe(true);
  for (const s of ['Öffne YouTube', 'Ruf 112 an']) expect(ok(s), s).toBe(false);
});
