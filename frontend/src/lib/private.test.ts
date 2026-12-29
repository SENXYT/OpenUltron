import { expect, it } from 'vitest';
import { forCloud, isPrivate } from './private';

it('knows what is private', () => {
  for (const s of ['Tagebuch: heute war schön', 'Schreib in mein Tagebuch, dass ich müde bin', 'Ultron, privat: ich habe Kopfschmerzen', 'Lies mir mein Tagebuch vor', 'Unter uns, ich mag das nicht', 'Hey Ultron, bitte vertraulich: was hilft bei Stress?', 'Mach einen Tagebucheintrag im Tagebuch', 'Neuer Tagebucheintrag'])
    expect(isPrivate(s), s).toBe(true);
  for (const s of ['Was ist ein Tagebuch?', 'Wer schrieb das Tagebuch der Anne Frank?', 'Wie wird das Wetter?', 'Was ist eine private Krankenversicherung?', 'Privatsphäre erklären'])
    expect(isPrivate(s), s).toBe(false);
});

it('hides private lines from online AIs', () => {
  const talk = [{ role: 'user', content: 'geheim', private: true }, { role: 'assistant', content: 'ok', private: true }, { role: 'user', content: 'Wetter?' }];
  expect(forCloud(talk)).toEqual([{ role: 'user', content: 'Wetter?' }]);
});
