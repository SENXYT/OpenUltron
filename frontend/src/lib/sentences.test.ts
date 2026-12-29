import { expect, it } from 'vitest';
import { firstSentence } from './sentences';

it('finds the first whole sentence', () => {
  expect(firstSentence('Hallo du. Wie geht es dir?')).toEqual(['Hallo du.', 10]);
  expect(firstSentence('Wirklich? Ja')).toEqual(['Wirklich?', 10]);
  expect(firstSentence('Noch nicht fertig.')).toBeNull(); // more may come: "3." and then " Mai"
});

it('goes on over German dates and abbreviations', () => {
  expect(firstSentence('Am 3. Mai ist z. B. Dr. Weber da. Danach nicht.')?.[0]).toBe('Am 3. Mai ist z. B. Dr. Weber da.');
  expect(firstSentence('Es war 2024. Dann kam mehr.')?.[0]).toBe('Es war 2024.');
  expect(firstSentence('Ich sagte „Hallo.“ Dann ging ich.')?.[0]).toBe('Ich sagte „Hallo.“');
});
