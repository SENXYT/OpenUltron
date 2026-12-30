import { useEffect, useState } from 'react';
import { startCircle } from '../../lib/extras/circle';
import { allowPilot, pilotState } from '../../lib/pilot';
import { Card, Row } from '../PhoneSettings';

/** "Stift-Kreis": how to start it, a try, and what it needs. */
export function CircleSettings() {
  const [pilot, setPilot] = useState<'old' | 'off' | 'ready'>('ready');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    const look = () => void pilotState().then((p) => (setPilot(p), p === 'ready' && setProblem('')));
    look();
    document.addEventListener('visibilitychange', look); // back from Android's settings
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  return <CircleCard pilot={pilot} problem={problem} onTry={() => void startCircle().then((r) => setProblem(r.said))} />;
}

export function CircleCard({ pilot, problem, onTry }: { pilot: 'old' | 'off' | 'ready'; problem: string; onTry: () => void }) {
  return (
    <>
      <Card>
        <div className="ps-text">
          <b>Stift-Kreis</b>
          <p>
            Kreise in jeder App etwas ein, mit dem S Pen oder dem Finger. Ultron erklärt es, übersetzt es, rechnet es aus oder schreibt den Text ab. Nur dieser Ausschnitt geht an die KI. So startest du ihn: Sag „Stift-Kreis“, halte die
            schwebende Kugel gedrückt, oder zieh dir die Kachel „Stift-Kreis“ in die Schnelleinstellungen.
          </p>
        </div>
        {pilot === 'off' && <Row name="Ultron Pilot einschalten" now="Dafür nötig: Nur so darf Ultron ein Bild vom Bildschirm machen. Bedienungshilfen, Installierte Apps, Ultron Pilot" out onClick={() => void allowPilot()} />}
      </Card>
      {pilot === 'old' ? <p className="jv-hint">Der Stift-Kreis braucht Android 11 oder neuer.</p> : pilot === 'ready' && <button className="jv-reset" onClick={onTry}>Jetzt ausprobieren</button>}
      {problem && <p className="jv-hint" role="alert">{problem}</p>}
    </>
  );
}
