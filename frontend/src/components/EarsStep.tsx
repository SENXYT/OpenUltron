import { DEVICE } from '../lib/device';
import { useCallback, useEffect, useState } from 'react';
import { errorText } from '../lib/brain';
import { earsDelete, earsGet, earsState, type EarsState } from '../lib/phone';

/** Settings, "Stimme und Sprache": loads Ultron's own ears, once. From then on he no longer needs Android's recognizer. */
export function EarsStep() {
  const [ears, setEars] = useState<EarsState | null>(null);
  const [note, setNote] = useState('');
  const look = useCallback(() => earsState().then(setEars), []);
  const s = ears?.state ?? 'none';
  useEffect(() => {
    void look();
    const t = setInterval(() => void look(), 1000);
    return () => clearInterval(t);
  }, [look]);
  const act = (what: () => Promise<void>) => (setNote(''), void what().catch((e) => setNote(errorText(e))).then(look));
  const pct = Math.min(100, Math.round((ears?.done ?? 0) * 100));
  return (
    <section className="pu ps-pu" aria-label="Eigene Ohren">
      <b>Eigene Ohren</b>
      {s === 'ready' ? (
        <p>Fertig. Ultron versteht dich jetzt selbst, auf dem {DEVICE} und ohne Internet. Dein Ton geht nicht an Google.</p>
      ) : (
        <p>Damit versteht Ultron dich selbst, auch wenn Androids Spracherkennung nicht antwortet. Kostenlos, ohne Internet, kein Ton verlässt das {DEVICE}.</p>
      )}
      {(s === 'none' || s === 'failed') && (
        <>
          {s === 'failed' && !note && <p role="status">Der Download wurde nicht fertig. Versuch es noch einmal.</p>}
          <button className="jv-reset jv-go" onClick={() => act(earsGet)}>Herunterladen (670 MB, im WLAN)</button>
        </>
      )}
      {(s === 'loading' || s === 'waiting' || s === 'checking') && (
        <>
          <progress max={100} value={s === 'checking' ? 100 : pct} aria-label="Download der Ohren" />
          <p role="status">
            {s === 'checking' ? 'Ich prüfe den Download …' : s === 'waiting' ? `Wartet auf WLAN (${pct} %). Bist du schon im WLAN? Dann stell es in den WLAN-Einstellungen auf „Nicht getaktet“.` : `${pct} %. Du kannst Ultron verlassen, es lädt weiter.`}
          </p>
        </>
      )}
      {(s === 'ready' || s === 'loading' || s === 'waiting') && (
        <button className="jv-reset" onClick={() => act(earsDelete)}>{s === 'ready' ? 'Entfernen (macht 670 MB frei)' : 'Abbrechen'}</button>
      )}
      <p role="alert">{note}</p>
    </section>
  );
}
