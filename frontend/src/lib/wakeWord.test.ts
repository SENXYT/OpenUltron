import { expect, it } from 'vitest';
import { calledWith } from './wakeWord';

it('takes the name off the front only', () => {
  expect(calledWith('Ultron, wie spät ist es?')).toBe('wie spät ist es?');
  expect(calledWith('Hey Ultra, öffne YouTube')).toBe('öffne YouTube');
  expect(calledWith('Privat, Ultron, ich habe Schulden')).toBe('Privat, Ultron, ich habe Schulden');
  expect(calledWith('Ultron, privat: mir geht es ultra schlecht')).toBe('privat: mir geht es ultra schlecht');
  expect(calledWith('Ultron!')).toBe('');
});
it('needs the name', () => {
  for (const s of ['Mir geht es ultra schlecht', 'Der Ultraschall ist morgen', 'Guten Morgen']) expect(calledWith(s), s).toBeNull();
});
