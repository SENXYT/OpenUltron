/** Settings for the calendar: whether Ultron may also show what is in the Android one. He only reads it. */
import { useCallback, useEffect, useState } from 'react';
import { allowCalendar, calendarState } from '../../lib/extras/calendar';

type Props = { state: 'ask' | 'ready' | 'none'; denied: boolean; onAllow: () => void };

export function CalendarChoice({ state, denied, onAllow }: Props) {
  if (state === 'none') return null;
  return (
    <fieldset>
      <legend>Android-Kalender</legend>
      {state === 'ask' ? (
        <>
          <p className="jv-hint">Ultron hat seinen eigenen Kalender. Wenn du willst, zeigt er auch die Termine aus deinem Android-Kalender mit an. Er ändert dort nichts.</p>
          <button className="jv-reset" onClick={onAllow}>Kalender erlauben</button>
          {denied && <p className="jv-hint" role="alert">Nicht erlaubt. Du kannst es in den Android-Einstellungen unter Apps, Ultron, Berechtigungen, Kalender ändern.</p>}
        </>
      ) : (
        <p className="jv-hint">Erlaubt. Die Termine aus deinem Android-Kalender stehen mit in Ultrons Kalender. Er ändert dort nichts.</p>
      )}
    </fieldset>
  );
}

export function CalendarSettings() {
  const [state, setState] = useState<Props['state']>('none');
  const [denied, setDenied] = useState(false);
  const look = useCallback(async () => setState(await calendarState()), []);
  useEffect(() => {
    void look();
    // Back from Android's own settings.
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [look]);
  return <CalendarChoice state={state} denied={denied} onAllow={() => void allowCalendar().then((ok) => (setDenied(!ok), look()))} />;
}
