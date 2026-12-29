import { expect, it } from 'vitest';
import { forCloud, isPrivate } from './private';

it('knows what is private', () => {
  for (const s of ['Tagebuch: heute war schön', 'Schreib in mein Tagebuch, dass ich müde bin', 'Ultron, privat: ich habe Kopfschmerzen', 'Lies mir mein Tagebuch vor', 'Unter uns, ich mag das nicht', 'Hey Ultron, bitte vertraulich: was hilft bei Stress?', 'Mach einen Tagebucheintrag im Tagebuch', 'Neuer Tagebucheintrag',
    'Tagebucheintrag: Heute habe ich mit Anna gestritten', 'Fürs Tagebuch: ich bin froh', 'Hey, Ultron, privat: ich habe Schulden', 'Hallo, Tagebuch: heute war gut', 'Private Notiz: Blutdruck 140', 'Das ist privat: ich habe Angst', 'Also privat: was hilft bei Kummer', 'Ich habe Schulden, das bleibt unter uns', 'Privat, Ultron, ich habe Schulden'])
    expect(isPrivate(s), s).toBe(true);
  for (const s of ['Was ist ein Tagebuch?', 'Wer schrieb das Tagebuch der Anne Frank?', 'Wie wird das Wetter?', 'Was ist eine private Krankenversicherung?', 'Privatsphäre erklären', 'Welche Privatschulen gibt es in Köln?', 'Das ist ein guter Film', 'Wie hieß das Tagebuch von Bridget Jones'])
    expect(isPrivate(s), s).toBe(false);
});

it('hides private lines from online AIs', () => {
  const talk = [{ role: 'user', content: 'geheim', private: true }, { role: 'assistant', content: 'ok', private: true }, { role: 'user', content: 'Wetter?' }];
  expect(forCloud(talk)).toEqual([{ role: 'user', content: 'Wetter?' }]);
});
