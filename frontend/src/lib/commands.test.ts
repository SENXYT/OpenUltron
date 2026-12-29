import { expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: async (_: string, c: { text?: string }) => (c.text === 'door' ? {} : { said: 'Opening Clock.' }) }));

import { nextClock, parseCommand, runCommand } from './commands';

const NOW = new Date(2026, 2, 1, 15, 0); // 1 March 2026, 3 pm
const said = (s: string, linked = false) => parseCommand(s, linked, NOW);

it.each([
  ['Open WhatsApp.', { action: 'open', text: 'WhatsApp' }],
  ['hey Ultron, can you open the camera app please', { action: 'open', text: 'camera' }],
  ['open माय जियो', { action: 'open', text: 'माय जियो' }],
  ['open settings', { action: 'settings', text: 'main' }],
  ['open Wi-Fi settings', { action: 'settings', text: 'wifi' }],
  ['Set an alarm for 7:30 am', { action: 'alarm', hour: 7, minute: 30, text: '' }],
  ['set alarm at 6 p.m. called gym', { action: 'alarm', hour: 18, minute: 0, text: 'gym' }],
  ['wake me up at 7', { action: 'alarm', hour: 7, minute: 0, text: 'Wake up' }],
  ['set a timer for 10 minutes', { action: 'timer', number: 600 }],
  ['start a 2 hour timer', { action: 'timer', number: 7200 }],
  ['remind me in 20 minutes to check the oven', { action: 'remindin', number: 1200, text: 'check the oven' }],
  ['remind me to stretch in an hour', { action: 'remindin', number: 3600, text: 'stretch' }],
  ['remind me to call mom at 5 pm', { action: 'remindat', hour: 17, minute: 0, text: 'call mom' }],
  ['remind me at 9 pm to lock the door', { action: 'remindat', hour: 21, minute: 0, text: 'lock the door' }],
  ['remind me tomorrow at 9 to pay the rent', { action: 'remindat', hour: 9, minute: 0, text: 'pay the rent' }],
  ['remind me to pay the rent tomorrow at 6 pm', { action: 'toofar' }],
  ['pause the music', { action: 'pause' }],
  ['play the next song', { action: 'next' }],
  ['volume 40%', { action: 'volume', number: 40 }],
  ['turn the volume up', { action: 'louder' }],
  ['turn on the flashlight', { action: 'torch', number: 1 }],
  ['torch off', { action: 'torch', number: 0 }],
  ["what's my battery", { action: 'battery' }],
  ['call +91 98765 43210', { action: 'call', text: '+919876543210' }],
  ['play Lonely by Akon', { action: 'playthis', text: 'Lonely by Akon' }],
  ['play a song called Kesariya on YouTube', { action: 'playthis', text: 'Kesariya' }],
])('%s', (text, want) => expect(said(text)).toEqual(want));

it.each([
  'open whatsapp and message Ravi, then call him back in the evening', 'turn on the lights', 'call me boss', 'call it a day', 'call Mom', 'set an alarm', 'remind me about the meeting', 'remind me to be kind',
  'set an alarm for 25', 'what is the time', 'how does a battery work', 'play a game with me', 'play chess', 'play', 'volume 400', 'set a timer for 0 seconds', '',
])('leaves "%s" to the AI', (text) => expect(said(text)).toBeNull());

it('linked to the PC, the PC does them unless you say "on my phone"', () => {
  expect(said('open youtube', true)).toBeNull();
  expect(said('open youtube on my phone', true)).toEqual({ action: 'open', text: 'youtube' });
  expect(said('turn on the torch on my phone', true)).toEqual({ action: 'torch', number: 1 });
});

it('reads clock times as the next moment they can mean', () => {
  const at = (t: string, morning = false) => nextClock(t, NOW, morning)?.toString() ?? null;
  expect(at('7')).toBe(new Date(2026, 2, 1, 19, 0).toString());
  expect(at('7', true)).toBe(new Date(2026, 2, 2, 7, 0).toString());
  expect(at('noon')).toBe(new Date(2026, 2, 2, 12, 0).toString());
  for (const bad of ['24', '7:61', '13 pm', '0 am', 'soon']) expect(at(bad)).toBeNull();
});

it('hands back what the phone cannot do', async () => {
  expect(await runCommand({ action: 'open', text: 'clock' })).toBe('Opening Clock.');
  expect(await runCommand({ action: 'open', text: 'door' })).toBeNull();
  expect(await runCommand({ action: 'toofar' })).toMatch(/24 Stunden/);
});

// Runs a check in a given time zone; vi.unstubAllEnvs puts TZ back afterwards.
function inZone(zone: string, run: () => void) {
  vi.stubEnv('TZ', zone);
  try {
    run();
  } finally {
    vi.unstubAllEnvs();
  }
}

it('keeps the wall-clock hour across a spring-forward change (US, 13 March 2027)', () => {
  inZone('America/New_York', () => {
    const now = new Date(2027, 2, 13, 20, 0); // Sat 8 pm, the clocks jump on Sunday at 2 am
    expect(parseCommand('set an alarm for 7 am', false, now)).toMatchObject({ action: 'alarm', hour: 7, minute: 0 });
    expect(parseCommand('remind me at 7 am to call mum', false, now)).toMatchObject({ action: 'remindat', hour: 7, minute: 0, text: 'call mum' });
    expect(nextClock('7', now, true)!.getHours()).toBe(7);
  });
});

it('keeps the wall-clock hour across a fall-back change (US, 6 November 2027)', () => {
  inZone('America/New_York', () => {
    const now = new Date(2027, 10, 6, 20, 0); // Sat 8 pm, the clocks go back on Sunday
    expect(parseCommand('set an alarm for 7 am', false, now)).toMatchObject({ action: 'alarm', hour: 7, minute: 0 });
    expect(parseCommand('remind me at 7 am to call mum', false, now)).toMatchObject({ action: 'remindat', hour: 7, minute: 0, text: 'call mum' });
    expect(nextClock('7', now, true)!.getHours()).toBe(7);
  });
});

it('reads a dot between the hour and the minutes as a colon', () => {
  expect(nextClock('5.30 pm', NOW)?.toString()).toBe(new Date(2026, 2, 1, 17, 30).toString());
  expect(parseCommand('set an alarm for 5.30 pm', false, NOW)).toEqual({ action: 'alarm', hour: 17, minute: 30, text: '' });
  expect(parseCommand('remind me at 5.30 pm to stretch', false, NOW)).toEqual({ action: 'remindat', hour: 17, minute: 30, text: 'stretch' });
  expect(parseCommand('set alarm at 5 p.m.', false, NOW)).toEqual({ action: 'alarm', hour: 17, minute: 0, text: '' });
});

const timer = (number: number) => ({ action: 'timer', number });
const alarm = (hour: number, minute = 0, text = '') => ({ action: 'alarm', hour, minute, text });
const remind = (hour: number, text: string, minute = 0) => ({ action: 'remindat', hour, minute, text });
const torch = (number: number) => ({ action: 'torch', number });
const open = (text: string) => ({ action: 'open', text });

// NOW is 3 pm.
it.each([
  ['Stell einen Timer auf 10 Minuten.', timer(600)],
  ['Stell mir bitte mal einen Timer auf zehn Minuten', timer(600)],
  ['hey Ultron, kannst du mir einen Timer auf 10 Minuten stellen?', timer(600)],
  ['Timer 10 Minuten', timer(600)],
  ['10 Minuten Timer', timer(600)],
  ['10-Minuten-Timer', timer(600)],
  ['starte einen Timer für eine halbe Stunde', timer(1800)],
  ['Timer auf anderthalb Stunden', timer(5400)],
  ['Timer auf eineinhalb Stunden', timer(5400)],
  ['Timer für eine Stunde und 20 Minuten', timer(4800)],
  ['Timer 1 Stunde 30 Minuten', timer(5400)],
  ['Timer auf zweieinhalb Minuten', timer(150)],
  ['Timer auf eine Viertelstunde', timer(900)],
  ['Timer auf fünfundvierzig Sekunden', timer(45)],
  ['Stell einen Wecker auf 7 Uhr', alarm(7)],
  ['Wecker auf 6 Uhr 30', alarm(6, 30)],
  ['Wecker heute um 11 Uhr abends', alarm(23)],
  ['Stell einen Wecker für 7 Uhr 30 morgens', alarm(7, 30)],
  ['Stelle den Wecker auf 19 Uhr', alarm(19)],
  ['Wecker auf 7.30', alarm(7, 30)],
  ['Stell einen Wecker auf 07:30 Uhr', alarm(7, 30)],
  ['weck mich um halb acht', alarm(7, 30, 'Aufstehen')],
  ['Weck mich um Viertel nach 7', alarm(7, 15, 'Aufstehen')],
  ['weck mich um Viertel vor 8', alarm(7, 45, 'Aufstehen')],
  ['weck mich um drei viertel acht', alarm(7, 45, 'Aufstehen')],
  ['weck mich um fünf vor halb acht', alarm(7, 25, 'Aufstehen')],
  ['weck mich um sieben', alarm(7, 0, 'Aufstehen')],
  ['weck mich morgen früh um 7', alarm(7, 0, 'Aufstehen')],
  ['kannst du mich um 7 Uhr wecken', alarm(7, 0, 'Aufstehen')],
  ['Stell einen Wecker auf 8 Uhr abends', alarm(20)],
  ['Stell einen Wecker auf 3 Uhr nachmittags', alarm(15)],
  ['Stell einen Wecker auf 11 Uhr nachts', alarm(23)],
  ['Stell einen Wecker für morgen um 7', alarm(7)],
  ['Stell einen Wecker auf Mittag', alarm(12)],
  ['Stell einen Wecker auf Mitternacht', alarm(0)],
  ['stell einen Wecker auf halb eins', alarm(0, 30)],
  ['Stell einen Wecker auf 18 Uhr namens Sport', alarm(18, 0, 'Sport')],
  ['Erinnere mich in 20 Minuten an die Wäsche', { action: 'remindin', number: 1200, text: 'die Wäsche' }],
  ['erinnere mich an die Wäsche in einer halben Stunde', { action: 'remindin', number: 1800, text: 'die Wäsche' }],
  ['erinnere mich in einer Stunde daran, den Ofen auszumachen', { action: 'remindin', number: 3600, text: 'den Ofen auszumachen' }],
  ['erinnere mich um 17 Uhr daran, Mama anzurufen', remind(17, 'Mama anzurufen')],
  ['erinnere mich um 17 Uhr Mama anzurufen', remind(17, 'Mama anzurufen')],
  ['erinnere mich morgen um 9 an den Zahnarzt', remind(9, 'den Zahnarzt')],
  ['erinnere mich an den Müll um 18 Uhr', remind(18, 'den Müll')],
  ['erinnere mich um 16 Uhr, dass ich los muss', remind(16, 'dass ich los muss')],
  ['kannst du mich um 17 Uhr daran erinnern, Mama anzurufen?', remind(17, 'Mama anzurufen')],
  ['kannst du mich bitte um 18 Uhr an den Müll erinnern', remind(18, 'den Müll')],
  ['erinnere mich morgen um 18 Uhr an den Müll', { action: 'toofar' }],
  ['erinnere mich in 3 Tagen an die Miete', { action: 'toofar' }],
  ['erinnere mich übermorgen um 9 an die Miete', { action: 'toofar' }],
  ['Pause', { action: 'pause' }],
  ['pausiere die Musik', { action: 'pause' }],
  ['Stopp die Musik', { action: 'pause' }],
  ['Musik aus', { action: 'pause' }],
  ['mach die Musik aus', { action: 'pause' }],
  ['weiter', { action: 'play' }],
  ['spiel weiter', { action: 'play' }],
  ['Musik an', { action: 'play' }],
  ['nächstes Lied', { action: 'next' }],
  ['nächster Titel', { action: 'next' }],
  ['überspringen', { action: 'next' }],
  ['vorheriges Lied', { action: 'previous' }],
  ['Lied zurück', { action: 'previous' }],
  ['lauter', { action: 'louder' }],
  ['mach bitte leiser', { action: 'quieter' }],
  ['mach die Musik etwas lauter', { action: 'louder' }],
  ['Lautstärke 40', { action: 'volume', number: 40 }],
  ['stell die Lautstärke auf 40 Prozent', { action: 'volume', number: 40 }],
  ['stumm', { action: 'volume', number: 0 }],
  ['mach stumm', { action: 'volume', number: 0 }],
  ['Ton aus', { action: 'volume', number: 0 }],
  ['Taschenlampe an', torch(1)],
  ['mach die Taschenlampe an', torch(1)],
  ['schalte die Taschenlampe ein', torch(1)],
  ['Taschenlampe ausschalten', torch(0)],
  ['kannst du die Taschenlampe bitte ausmachen', torch(0)],
  ['Wie voll ist der Akku?', { action: 'battery' }],
  ['Akkustand', { action: 'battery' }],
  ['wie viel Akku habe ich noch', { action: 'battery' }],
  ['öffne die WLAN-Einstellungen', { action: 'settings', text: 'wifi' }],
  ['Öffne die wlan Einstellungen', { action: 'settings', text: 'wifi' }],
  ['öffne die Akkueinstellungen', { action: 'settings', text: 'battery' }],
  ['Einstellungen öffnen', { action: 'settings', text: 'main' }],
  ['zeig mir die Benachrichtigungseinstellungen', { action: 'settings', text: 'notifications' }],
  ['Ruf 0171 1234567 an', { action: 'call', text: '01711234567' }],
  ['wähle 110 112', { action: 'call', text: '110112' }],
  ['rufe die Nummer 030 12345 an', { action: 'call', text: '03012345' }],
  ['Spiel Atemlos', { action: 'playthis', text: 'Atemlos' }],
  ['kannst du Atemlos abspielen', { action: 'playthis', text: 'Atemlos' }],
  ['kannst du die Musik abspielen', { action: 'play' }],
  ['weck mich um halb acht abends', alarm(19, 30, 'Aufstehen')],
  ['stell mal bitte einen Timer auf 5 Minuten', timer(300)],
  ['spiele das Lied Atemlos auf YouTube', { action: 'playthis', text: 'Atemlos' }],
  ['spiel Nena bei Spotify', { action: 'playthis', text: 'Nena' }],
  ['Öffne YouTube', open('YouTube')],
  ['Starte Spotify.', open('Spotify')],
  ['Mach YouTube auf', open('YouTube')],
  ['YouTube öffnen', open('YouTube')],
  ['geh auf Chrome', open('Chrome')],
  ['öffne die YouTube App', open('YouTube')],
  ['öffne die App YouTube', open('YouTube')],
  ['kannst du bitte YouTube für mich öffnen', open('YouTube')],
  ['Öffne die Tür', open('Tür')],
  ['Morgenbriefing', { action: 'brief', text: '' }],
  ['Morgen-Briefing für Berlin', { action: 'brief', text: 'Berlin' }],
  ['guten Morgen Briefing', { action: 'brief', text: '' }],
  ['Tagesüberblick', { action: 'brief', text: '' }],
  ['gib mir mein Briefing', { action: 'brief', text: '' }],
])('Deutsch: %s', (text, want) => expect(said(text)).toEqual(want));

it.each([
  'stopp', 'Stop', 'halt', 'Wie stelle ich einen Timer?', 'stell einen Timer', 'Licht an', 'mach das Licht an', 'guten Morgen', 'Spiel mit mir', 'spiel ein Spiel', 'spiel Schach',
  'weck mich', 'stell einen Wecker', 'Wecker auf 25 Uhr', 'erinnere mich an die Miete', 'erinnere mich daran, dass du nett bist', 'erinnere mich morgen an den Müll',
  'ruf Mama an', 'Lautstärke 400', 'wie funktioniert ein Akku', 'wie kann ich YouTube öffnen', 'mach Pause mit dem Lernen', 'was ist ein Timer', 'Morgenbriefing in zwei Sätzen',
  'Timer auf 0 Minuten', 'Timer auf zwei Tage', 'stell einen Wecker auf heute morgen um 7',
])('Deutsch bleibt bei der KI: "%s"', (text) => expect(said(text)).toBeNull());

it('mit verbundenem PC nur "auf dem Tablet"', () => {
  expect(said('öffne YouTube', true)).toBeNull();
  expect(said('öffne YouTube auf dem Tablet', true)).toEqual(open('YouTube'));
  expect(said('YouTube auf dem Handy öffnen', true)).toEqual(open('YouTube'));
  expect(said('Taschenlampe hier auf dem Gerät an', true)).toEqual(torch(1));
});

it('ein Wecker für morgen klingelt nicht schon heute', () => {
  const early = new Date(2026, 2, 1, 6, 0);
  expect(parseCommand('weck mich morgen um 7', false, early)).toEqual({ action: 'toofar' });
});
