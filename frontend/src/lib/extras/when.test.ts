import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseDay, parseWhen, sayWhen } from './when';

declare const process: { env: Record<string, string | undefined> }; // Node, which runs the tests
const zone = process.env.TZ;
beforeAll(() => void (process.env.TZ = 'Europe/Berlin'));
afterAll(() => void (process.env.TZ = zone));

const two = (n: number) => String(n).padStart(2, '0');
const stamp = (d: Date, allDay: boolean) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}${allDay ? '' : ` ${two(d.getHours())}:${two(d.getMinutes())}`}`;
/** "2026-12-31 15:00", "… > end", "… | rest" */
function read(said: string, now: string) {
  const w = parseWhen(said, new Date(now));
  if (!w) return null;
  return `${stamp(w.start, w.allDay)}${w.end ? ` > ${stamp(w.end, w.allDay)}` : ''}${w.rest ? ` | ${w.rest}` : ''}`;
}
const WED = '2026-12-30T14:00'; // Wednesday

describe('days', () => {
  it.each([
    ['heute Zahnarzt', '2026-12-30 | Zahnarzt'],
    ['morgen Zahnarzt', '2026-12-31 | Zahnarzt'],
    ['übermorgen Zahnarzt', '2027-01-01 | Zahnarzt'],
    ['am Freitag Zahnarzt', '2027-01-01 | Zahnarzt'],
    ['nächsten Montag Sport', '2027-01-04 | Sport'],
    ['übernächsten Montag Sport', '2027-01-11 | Sport'],
    ['am Mittwoch Sport', '2027-01-06 | Sport'],
    ['diesen Mittwoch Sport', '2026-12-30 | Sport'],
    ['Freitag in einer Woche Sport', '2027-01-08 | Sport'],
    ['nächste Woche Dienstag Sport', '2027-01-05 | Sport'],
    ['Dienstag nächste Woche Sport', '2027-01-05 | Sport'],
    ['am Sonnabend Markt', '2027-01-02 | Markt'],
    ['am 3. Januar Brunch', '2027-01-03 | Brunch'],
    ['am dritten Januar Brunch', '2027-01-03 | Brunch'],
    ['am 3.1. Brunch', '2027-01-03 | Brunch'],
    ['3.1. Brunch', '2027-01-03 | Brunch'],
    ['am 3.1 Brunch', '2027-01-03 | Brunch'],
    ['am dritten ersten Brunch', '2027-01-03 | Brunch'],
    ['am 24.12.2026 Feier', '2026-12-24 | Feier'],
    ['am 24.12. Feier', '2027-12-24 | Feier'],
    ['am 31. Dezember Silvester', '2026-12-31 | Silvester'],
    ['am 30. Dezember Arzt', '2026-12-30 | Arzt'],
    ['am 29. Februar Party', '2028-02-29 | Party'],
    ['am 1. März 2028 Party', '2028-03-01 | Party'],
    ['am 15. Friseur', '2027-01-15 | Friseur'],
    ['am 31. Friseur', '2026-12-31 | Friseur'],
    ['in drei Tagen Friseur', '2027-01-02 | Friseur'],
    ['in zwei Wochen Friseur', '2027-01-13 | Friseur'],
    ['heute in einer Woche Friseur', '2027-01-06 | Friseur'],
    ['in einem Monat TÜV', '2027-01-30 | TÜV'],
    ['Urlaub vom 3. bis 5. Januar', '2027-01-03 > 2027-01-06 | Urlaub'],
    ['Messe vom 30. Januar bis zum 2. Februar', '2027-01-30 > 2027-02-03 | Messe'],
    ['ganztägig Umzug am Freitag', '2027-01-01 | Umzug'],
    ['morgen den ganzen Tag Umzug', '2026-12-31 | Umzug'],
  ])('%s', (said, want) => expect(read(said, WED)).toBe(want));
});

describe('times', () => {
  it.each([
    ['heute Abend Kino', '2026-12-30 19:00 | Kino'],
    ['morgen früh Joggen', '2026-12-31 08:00 | Joggen'],
    ['morgen Nachmittag Kaffee', '2026-12-31 15:00 | Kaffee'],
    ['heute Nachmittag um 3 Kaffee', '2026-12-30 15:00 | Kaffee'],
    ['um 15 Uhr Zahnarzt', '2026-12-30 15:00 | Zahnarzt'],
    ['um 13 Uhr Zahnarzt', '2026-12-31 13:00 | Zahnarzt'],
    ['um halb vier Zahnarzt', '2026-12-30 15:30 | Zahnarzt'],
    ['halb vier nachts Flug', '2026-12-31 03:30 | Flug'],
    ['um 4 Uhr früh Flug', '2026-12-31 04:00 | Flug'],
    ['um Viertel nach acht Schule', '2026-12-31 08:15 | Schule'],
    ['um Viertel vor neun abends Film', '2026-12-30 20:45 | Film'],
    ['um drei viertel fünf Tee', '2026-12-30 16:45 | Tee'],
    ['morgen um zehn vor halb vier Tee', '2026-12-31 15:20 | Tee'],
    ['um halb eins Essen', '2026-12-31 12:30 | Essen'],
    ['15:30 Meeting', '2026-12-30 15:30 | Meeting'],
    ['um 15.30 Uhr Meeting', '2026-12-30 15:30 | Meeting'],
    ['morgen um 10 Meeting', '2026-12-31 10:00 | Meeting'],
    ['heute um 8 Meeting', '2026-12-30 20:00 | Meeting'],
    ['um fünfzehn Uhr dreißig Meeting', '2026-12-30 15:30 | Meeting'],
    ['am dritten Januar um zwölf Uhr Meeting', '2027-01-03 12:00 | Meeting'],
    ['am Freitag um 15 Uhr Zahnarzt', '2027-01-01 15:00 | Zahnarzt'],
    ['am Mittwoch um 16 Uhr Sport', '2026-12-30 16:00 | Sport'],
    ['am Mittwoch um 9 Uhr Sport', '2027-01-06 09:00 | Sport'],
    ['Freitagabend Grillen', '2027-01-01 19:00 | Grillen'],
    ['am Montagmorgen Müll', '2027-01-04 08:00 | Müll'],
    ['von 14 bis 16 Uhr Workshop', '2026-12-31 14:00 > 2026-12-31 16:00 | Workshop'],
    ['morgen 9 bis 17 Uhr Seminar', '2026-12-31 09:00 > 2026-12-31 17:00 | Seminar'],
    ['morgen von 2 bis 4 Seminar', '2026-12-31 14:00 > 2026-12-31 16:00 | Seminar'],
    ['am Freitag von 22 bis 2 Uhr Party', '2027-01-01 22:00 > 2027-01-02 02:00 | Party'],
    ['morgen zwischen 10 und 11 Uhr Anruf', '2026-12-31 10:00 > 2026-12-31 11:00 | Anruf'],
    ['morgen um 10 Uhr für zwei Stunden Lernen', '2026-12-31 10:00 > 2026-12-31 12:00 | Lernen'],
    ['um zweiundzwanzig Uhr Film', '2026-12-30 22:00 | Film'],
    ['um 10 Uhr bis 11 Uhr 30 Anruf', '2026-12-31 10:00 > 2026-12-31 11:30 | Anruf'],
    ['in einer Stunde Pause', '2026-12-30 15:00 | Pause'],
    ['in 45 Minuten Pause', '2026-12-30 14:45 | Pause'],
    ['in anderthalb Stunden Pause', '2026-12-30 15:30 | Pause'],
    ['in einer halben Stunde Pause', '2026-12-30 14:30 | Pause'],
    ['in drei Tagen um 15 Uhr Friseur', '2027-01-02 15:00 | Friseur'],
    ['Termin mit Herrn Freitag am Montag um 11', '2027-01-04 11:00 | Termin mit Herrn Freitag'],
    ['Zahnarzt am Freitag, den 8. Januar, um 15 Uhr', '2027-01-08 15:00 | Zahnarzt'],
  ])('%s', (said, want) => expect(read(said, WED)).toBe(want));
});

describe('edges', () => {
  it.each([
    ['in zwei Stunden Sekt', '2026-12-31T23:00', '2027-01-01 01:00 | Sekt'],
    ['morgen Kater', '2026-12-31T23:59', '2027-01-01 | Kater'],
    ['morgen Miete', '2027-01-31T10:00', '2027-02-01 | Miete'],
    ['am 31. Miete', '2027-02-01T10:00', '2027-03-31 | Miete'],
    ['am 29.2. Party', '2028-02-28T10:00', '2028-02-29 | Party'],
    ['morgen Party', '2028-02-28T10:00', '2028-02-29 | Party'],
    // Spring forward (28 March 2027) and back (31 October 2027): calendar days, the clock as said.
    ['morgen um 9 Uhr Lauf', '2027-03-27T12:00', '2027-03-28 09:00 | Lauf'],
    ['in zwei Tagen um 9 Uhr Lauf', '2027-03-27T00:30', '2027-03-29 09:00 | Lauf'],
    ['in einer Woche Lauf', '2027-03-25T23:30', '2027-04-01 | Lauf'],
    ['morgen um 9 Uhr Lauf', '2027-10-30T23:30', '2027-10-31 09:00 | Lauf'],
    ['um 8 Uhr Lauf', '2027-10-30T12:00', '2027-10-31 08:00 | Lauf'],
  ])('%s at %s', (said, now, want) => expect(read(said, now)).toBe(want));

  it('finds nothing where there is no time, and no day that does not exist', () => {
    for (const said of ['Zahnarzt', 'Guten Morgen', 'Treffen mit Frau Morgen', 'Was ist ein Kalender', 'Ich habe eine Frage', 'Kauf 3 Äpfel', 'am 31. April Ausflug', 'am 30.2. Ausflug'])
      expect(parseWhen(said, new Date(WED))).toBeNull();
  });
});

describe('stretches and saying', () => {
  const day = (said: string, now = WED) => {
    const d = parseDay(said, new Date(now));
    return d && `${stamp(d.from, true)} > ${stamp(d.to, true)} ${d.name} | ${d.rest}`;
  };
  it.each([
    ['Was steht heute an', '2026-12-30 > 2026-12-31 heute | Was steht an'],
    ['morgen', '2026-12-31 > 2027-01-01 morgen | '],
    ['diese Woche', '2026-12-28 > 2027-01-04 diese Woche | '],
    ['nächste Woche', '2027-01-04 > 2027-01-11 nächste Woche | '],
    ['am Wochenende', '2027-01-02 > 2027-01-04 am Wochenende | '],
    ['am Freitag', '2027-01-01 > 2027-01-02 übermorgen | '],
    ['am Mittwoch', '2026-12-30 > 2026-12-31 heute | '],
    ['am 8. Januar', '2027-01-08 > 2027-01-09 am Freitag, 8. Januar 2027 | '],
    ['gestern', '2026-12-29 > 2026-12-30 gestern | '],
    ['nächsten Monat', '2027-01-01 > 2027-02-01 nächsten Monat | '],
  ])('%s', (said, want) => expect(day(said)).toBe(want));
  it('has no day for other sentences', () => expect(day('Wann habe ich Zahnarzt')).toBeNull());
  it('speaks a time', () => {
    const now = new Date(WED);
    expect(sayWhen(new Date('2026-12-31T15:00'), false, now)).toBe('morgen um 15 Uhr');
    expect(sayWhen(new Date('2027-01-08T15:30'), false, now)).toBe('am Freitag, 8. Januar 2027, um 15 Uhr 30');
    expect(sayWhen(new Date('2026-12-30T00:00'), true, now)).toBe('heute');
    expect(sayWhen(new Date('2027-03-29T00:00'), true, new Date('2027-03-27T23:00'))).toBe('übermorgen');
  });
});
