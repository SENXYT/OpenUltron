/** Settings for the calendar: may Ultron use it, and which one gets new appointments. */
import { useCallback, useEffect, useState } from 'react';
import { allowCalendar, CALENDAR_KEY, calendars, calendarState, type CalendarInfo } from '../../lib/extras/calendar';
import { Card } from '../PhoneSettings';

type Props = { state: 'ask' | 'ready' | 'none'; list: CalendarInfo[]; chosen: string; denied: boolean; onAllow: () => void; onPick: (id: string) => void };

export function CalendarChoice({ state, list, chosen, denied, onAllow, onPick }: Props) {
  if (state === 'none') return null;
  // The one a new appointment goes to, also when your choice is gone.
  const now = (list.find((c) => c.id === chosen) ?? list.find((c) => c.primary) ?? list[0])?.id;
  return (
    <fieldset>
      <legend>Kalender</legend>
      {state === 'ask' ? (
        <>
          <p className="jv-hint">Damit Ultron dir Termine vorlesen und nach deinem Ja eintragen kann.</p>
          <button className="jv-reset" onClick={onAllow}>Kalender erlauben</button>
          {denied && <p className="jv-hint" role="alert">Nicht erlaubt. Du kannst es in den Android-Einstellungen unter Apps, Ultron, Berechtigungen, Kalender ändern.</p>}
        </>
      ) : list.length ? (
        <>
          <p className="jv-hint">Ultron darf deinen Kalender nutzen. Neue Termine kommen in diesen:</p>
          <Card>
            {list.map((c) => (
              <label key={c.id} className="ps-row">
                <span><b>{c.name}</b><small>{c.account}</small></span>
                <input type="radio" name="calendar" checked={now === c.id} onChange={() => onPick(c.id)} />
              </label>
            ))}
          </Card>
        </>
      ) : (
        <p className="jv-hint">Erlaubt. Es gibt aber keinen Kalender, in den Ultron schreiben darf. Richte in deiner Kalender-App ein Konto ein.</p>
      )}
    </fieldset>
  );
}

export function CalendarSettings() {
  const [state, setState] = useState<Props['state']>('none');
  const [list, setList] = useState<CalendarInfo[]>([]);
  const [chosen, setChosen] = useState(() => localStorage.getItem(CALENDAR_KEY) ?? '');
  const [denied, setDenied] = useState(false);
  const look = useCallback(async () => {
    const now = await calendarState();
    if (now === 'ready') setList(await calendars());
    setState(now);
  }, []);
  useEffect(() => {
    void look();
    // Back from Android's own settings.
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [look]);
  return (
    <CalendarChoice
      state={state}
      list={list}
      chosen={chosen}
      denied={denied}
      onAllow={() => void allowCalendar().then((ok) => (setDenied(!ok), look()))}
      onPick={(id) => (localStorage.setItem(CALENDAR_KEY, id), setChosen(id))}
    />
  );
}
