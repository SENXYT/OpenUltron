/** Settings for the morning briefing and the evening check: what is in it, and when the tablet reminds you. */
import { useState } from 'react';
import { briefPrefs, CITY_KEY, setBriefPrefs, type BriefPrefs } from '../../lib/brief';
import { dailyTimes, setDaily, type Daily, type Times } from '../../lib/extras/schedule';
import { plan } from '../../lib/extras/alerts';
import { offers, setOffers } from '../../lib/extras/study';
import { setWeek, weekOn } from '../../lib/extras/week';
import { Card, Switch } from '../PhoneSettings';

const PARTS: [keyof BriefPrefs, string, string][] = [
  ['events', 'Termine', 'Was heute noch kommt, wenn der Kalender erlaubt ist'],
  ['tasks', 'Aufgaben', 'Was auf deiner Liste steht'],
  ['weather', 'Wetter', 'Braucht das Internet'],
  ['news', 'Nachrichten', 'Drei Schlagzeilen, braucht das Internet'],
];
const FIRST: Record<Daily, string> = { morning: '07:00', evening: '21:00' };
export const NO_NOTIFY = 'Android hat Benachrichtigungen nicht erlaubt.';

type Props = {
  prefs: BriefPrefs;
  city: string;
  times: Times;
  note: string;
  onPrefs: (p: BriefPrefs) => void;
  onCity: (city: string) => void;
  onTime: (id: Daily, at: string | null) => void;
  week?: boolean;
  exams?: boolean;
  onExams?: (on: boolean) => void;
  onWeek?: (on: boolean) => void;
};

export function BriefCard({ prefs, city, times, note, onPrefs, onCity, onTime, week, onWeek, exams, onExams }: Props) {
  const daily = (id: Daily, name: string, about: string) => (
    <>
      <Switch name={name} now={about} on={!!times[id]} onFlip={(on) => onTime(id, on ? FIRST[id] : null)} />
      {times[id] && (
        <label className="ps-row">
          <span><b>Uhrzeit</b></span>
          <input type="time" aria-label={`Uhrzeit: ${name}`} style={{ minHeight: 44 }} value={times[id]} onChange={(e) => e.target.value && onTime(id, e.target.value)} />
        </label>
      )}
    </>
  );
  return (
    <fieldset>
      <legend>Morgen-Briefing und Abend-Check</legend>
      <p className="jv-hint">Sag „Morgenbriefing“ oder „Wie sieht mein Tag aus?“, abends „Abend-Check“. Das steht im Briefing:</p>
      <Card>
        {PARTS.map(([key, name, about]) => <Switch key={key} name={name} now={about} on={prefs[key]} onFlip={(on) => onPrefs({ ...prefs, [key]: on })} />)}
        <label className="ps-row">
          <span><b>Stadt fürs Wetter</b></span>
          <input type="text" style={{ minHeight: 44, minWidth: 0, width: '45%', padding: '0 12px' }} maxLength={50} placeholder="z. B. Köln" value={city} onChange={(e) => onCity(e.target.value)} />
        </label>
        <Switch name="Auf „Guten Morgen“ antworten" now="Von 4 bis 11 Uhr kommt dann das Briefing" on={prefs.hello} onFlip={(on) => onPrefs({ ...prefs, hello: on })} />
      </Card>
      <Card>
        {daily('morning', 'Jeden Morgen erinnern', 'Eine Benachrichtigung zum Briefing')}
        {daily('evening', 'Jeden Abend erinnern', 'Eine Benachrichtigung zum Abend-Check')}
        {onWeek && <Switch name="Wochenrückblick" now="Sonntags um 18 Uhr eine Benachrichtigung" on={!!week} onFlip={onWeek} />}
        {onExams && <Switch name="Lernplan vorschlagen" now="Fragt einmal, wenn eine Klausur näher kommt" on={!!exams} onFlip={onExams} />}
      </Card>
      {note && <p className="jv-hint" role="alert">{note}</p>}
    </fieldset>
  );
}

export function BriefSettings() {
  const [prefs, setPrefs] = useState(briefPrefs);
  const [city, setCity] = useState(() => localStorage.getItem(CITY_KEY) ?? '');
  const [times, setTimes] = useState(dailyTimes);
  const [note, setNote] = useState('');
  const [week, setWeekOn] = useState(weekOn);
  const [exams, setExams] = useState(offers);
  return (
    <BriefCard
      prefs={prefs}
      city={city}
      times={times}
      note={note}
      onPrefs={(p) => (setBriefPrefs(p), setPrefs(briefPrefs()))}
      onCity={(c) => {
        setCity(c);
        if (c.trim()) localStorage.setItem(CITY_KEY, c.trim());
        else localStorage.removeItem(CITY_KEY);
      }}
      onTime={(id, at) => {
        setNote('');
        void setDaily(id, at).then((ok) => (setTimes(dailyTimes()), ok || setNote(NO_NOTIFY)));
      }}
      week={week}
      exams={exams}
      onExams={(on) => (setOffers(on), setExams(on))}
      onWeek={(on) => (setWeek(on), setWeekOn(on), void plan())}
    />
  );
}
