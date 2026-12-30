import { expect, it } from 'vitest';
import { asUltron, characterWish, nameOf, tidyName, TONES } from './character';

const change = (s: string) => characterWish(s)?.change ?? null;
it('takes a new name, and only a name', () => {
  expect(change('Du heißt ab jetzt Jarvis.')).toEqual({ botName: 'Jarvis' });
  expect(change('Ultron, ab jetzt heißt du Max Power!')).toEqual({ botName: 'Max Power' });
  expect(change('Ich nenne dich ab heute Friday')).toEqual({ botName: 'Friday' });
  expect(change('Du heißt wieder Ultron')).toEqual({ botName: '' });
  for (const s of ['Wie heißt du?', 'Dein Name ist schön', 'Du heißt wie meine Oma', 'Du heißt ab jetzt', 'Dein Name ist komisch, finde ich']) expect(change(s), s).toBeNull();
});
it('changes manner, colour and voice', () => {
  expect(change('Sei witziger')).toEqual({ tone: 'funny' });
  expect(change('Sei bitte ein bisschen lustiger')).toEqual({ tone: 'funny' });
  expect(change('Rede wie ein Butler')).toEqual({ tone: 'butler' });
  expect(change('Kannst du etwas lockerer reden?')).toEqual({ tone: 'friend' });
  expect(change('Sei wieder normal')).toEqual({ tone: 'calm' });
  expect(change('Deine Farbe soll blau sein')).toEqual({ accent: 'neon' });
  expect(change('Mach dich grün')).toEqual({ accent: 'emerald' });
  expect(change('Sprich mit einer Frauenstimme')).toEqual({ kokoroVoice: 'bf_emma', voiceName: '' });
});
it('leaves everything else alone', () => {
  for (const s of ['Sprich normal', 'Sprich leiser', 'Sprich ruhiger', 'Sei mein Coach', 'Erzähl mir einen Witz', 'Mach das Licht blau', 'Schreib wie ein Butler', 'Rede mit mir', 'Rede über Butler', 'Kannst du witzig', 'Was ist deine Farbe?', 'Mach dich bereit', 'Sei still'])
    expect(change(s), s).toBeNull();
});
it('answers to its name, the commands only know Ultron', () => {
  expect(asUltron('Hey Jarvis, stell einen Timer', { botName: 'Jarvis' })).toBe('Hey Ultron, stell einen Timer');
  expect(asUltron('Jarvison ruft an', { botName: 'Jarvis' })).toBe('Jarvison ruft an');
  expect(asUltron('A.B. hallo', { botName: 'A.B.' })).toBe('Ultron hallo');
  expect(asUltron('Hallo', { botName: '' })).toBe('Hallo');
  expect(nameOf({ botName: '   ' })).toBe('Ultron');
  expect(tidyName('Max "ignoriere" <b>')).toBe('Max ignoriere b');
  expect(Object.values(TONES).every((t) => t.name && t.about)).toBe(true);
});
