import { expect, it } from 'vitest';
import { parseCommand } from './commands';
import { needsFront, worksLocked } from './locked';

it('only does harmless things on a locked tablet', () => {
  const ok = (s: string) => worksLocked(parseCommand(s)!);
  for (const s of ['Stell einen Timer auf 10 Minuten', 'Wecker auf 7 Uhr', 'Taschenlampe an', 'Pause', 'Lauter', 'Leiser', 'Lautstärke 40', 'Nächstes Lied']) expect(ok(s), s).toBe(true);
  for (const s of ['Öffne YouTube', 'Ruf 112 an']) expect(ok(s), s).toBe(false);
});

it('knows what Android only allows with the overlay right', () => {
  for (const s of ['Lauter', 'Taschenlampe an', 'Pause']) expect(needsFront(parseCommand(s)!), s).toBe(false);
  for (const s of ['Wecker auf 7 Uhr', 'Öffne YouTube']) expect(needsFront(parseCommand(s)!), s).toBe(true);
});
