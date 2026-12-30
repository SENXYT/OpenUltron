import { DEVICE } from '../lib/device';
import { useEffect, useState } from 'react';
import { errorText } from '../lib/brain';
import { liveAllowOrb, liveSet, liveStart, liveStop, type Live } from '../lib/live';
import type { Settings } from '../pages/UltronPage';
import { Card, Pick, Row, Switch } from './PhoneSettings';

type Props = { live: Live | null; onLive: (l: Live | null) => void; refresh: () => Promise<Live | null>; settings: Settings; update: (p: Partial<Settings>) => void };

/** "Hintergrund": Ultron keeps running until you switch it off. */
export function BackgroundSettings({ live, onLive, refresh, settings: s, update }: Props) {
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => void refresh(), [refresh]);
  const run = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setProblem('');
    try {
      await what();
    } catch (e) {
      setProblem(errorText(e));
    }
    onLive(await refresh());
    setBusy(false);
  };
  const orb = live?.orb ?? true;
  const word = live?.wordOn ?? true;
  const on = !!live?.on;
  return (
    <>
      <Card>
        <Switch
          name="Ultron läuft"
          now={on ? 'An, bis du ihn ausmachst. Auch mit „Stopp“ in der Benachrichtigung' : 'Aus. Beim Einschalten fragt Android nach Mikrofon und Benachrichtigungen'}
          on={on}
          onFlip={(want) => !busy && void run(() => (want ? liveStart({ orb, word }) : liveStop()))}
        />
      </Card>
      {problem && <p className="jv-hint" role="alert">{problem}</p>}
      <Card>
        <Switch
          name="Auf „Ultron“ hören"
          now={live && !live.word ? `Geht auf diesem ${DEVICE} gerade nicht` : `Auch in anderen Apps. Erkannt wird das Wort nur auf dem ${DEVICE}, vorher verlässt kein Ton das ${DEVICE}`}
          on={word && live?.word !== false}
          onFlip={(want) => live?.word !== false && void run(() => liveSet({ word: want }))}
        />
        <Switch name="Schwebende Kugel" now="Über anderen Apps. Verschieben, antippen zum Sprechen, lange drücken für das Menü" on={orb} onFlip={(want) => void run(() => liveSet({ orb: want }))} />
        {live && !live.overlay && (
          <Row name="„Über anderen Apps einblenden“ erlauben" now="Dafür nötig: die Kugel, und dass Ultron aus einer anderen App heraus Apps öffnet oder Timer stellt" onClick={() => void liveAllowOrb()} />
        )}
        <Switch name="Bildschirm anlassen" now="Solange Ultron läuft und Ultron oder die Kugel zu sehen ist. Braucht viel Akku" on={s.screenOn} onFlip={(screenOn) => update({ screenOn })} />
      </Card>
      <Pick name="Pilot schaltet sich ab nach" now={String(s.pilotMin)} from={[['5', '5 Min.'], ['15', '15 Min.'], ['30', '30 Min.'], ['0', 'Nie']]} onPick={(v) => update({ pilotMin: Number(v) as Settings['pilotMin'] })} />
      <p className="jv-hint">
        Geht Ultron im Hintergrund von selbst aus? Öffne die Android-Einstellungen: Apps, Mein Ultron, Akku, dann „Nicht eingeschränkt“. Nach einem Neustart des Tablets läuft Ultron weiter, sobald du die App einmal öffnest.
      </p>
      <p className="jv-hint">Ist das {DEVICE} gesperrt, macht Ultron nur Harmloses: Timer, Wecker, Musik, Licht und einfache Fragen.</p>
    </>
  );
}
