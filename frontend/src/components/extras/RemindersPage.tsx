import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { MapPin, X } from 'lucide-react';
import { mayRemind, readRules, removePlace, removeRule, savePlace, sayRule, type Kept, type May } from '../../lib/extras/remind';
import type { PageProps } from './ExtraPage';
import { Frame } from './Frame';

export default function RemindersPage({ onClose, ask }: PageProps) {
  const [kept, setKept] = useState<Kept | null>(null);
  const [may, setMay] = useState<May | null>(null);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [k, m] = await Promise.all([readRules(), mayRemind()]);
    setKept(k);
    setMay(m);
  }, []);
  useEffect(() => void load(), [load]);
  const drop = (what: Promise<void>) => void what.then(() => setNote(''), () => setNote('Das konnte ich nicht löschen.')).then(load);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const place = name.trim();
    if (!place) return;
    if (may?.place !== 'ready') return ask(`Merk dir diesen Ort als ${place}`); // he explains and asks first
    setBusy(true);
    setNote('Ich schaue nach, wo wir sind …');
    const problem = await savePlace(place);
    setNote(problem || `Gemerkt: Hier ist ${place}.`);
    if (!problem) setName('');
    setBusy(false);
    void load();
  };
  if (!kept) return <Frame title="Erinnerungen" onClose={onClose}>{null}</Frame>;
  const { rules, places } = kept;
  return (
    <Frame title="Erinnerungen" onClose={onClose}>
      {rules.length ? (
        <ul className="xp-card" aria-label="Erinnerungen">
          {rules.map((r) => (
            <li key={r.id} className="xp-row">
              <span>{r.text}<small>{sayRule(r)}</small></span>
              <button className="xp-ico" onClick={() => drop(removeRule(r.id))} aria-label={`„${r.text}“ löschen`}><X size={20} /></button>
            </li>
          ))}
        </ul>
      ) : <p className="xp-small">Noch nichts da. Sag zum Beispiel: „Erinnere mich an die Hausaufgaben, wenn ich YouTube öffne“ oder „Erinnere mich an die Wäsche, wenn ich nach Hause komme“.</p>}
      {may && !may.pilot && rules.some((r) => !r.place) && <p className="xp-small" role="status">Der Pilot ist aus. Ohne ihn sehe ich nicht, welche App du öffnest: Einstellungen, Pilot.</p>}
      {may && !may.live && rules.some((r) => r.place) && <p className="xp-small" role="status">Ultron läuft gerade nicht im Hintergrund. Orte erkenne ich nur, solange er läuft.</p>}
      <h3>Orte</h3>
      {places.length > 0 && (
        <ul className="xp-card" aria-label="Orte">
          {places.map((p) => (
            <li key={p} className="xp-row"><MapPin size={20} aria-hidden /><span>{p}</span>
              <button className="xp-ico" onClick={() => drop(removePlace(p))} aria-label={`${p} und seine Erinnerungen löschen`}><X size={20} /></button>
            </li>
          ))}
        </ul>
      )}
      <form className="xp-line" onSubmit={(e) => void add(e)}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Wie heißt der Ort, an dem du gerade bist?" aria-label="Name für diesen Ort" maxLength={40} enterKeyHint="done" />
        <button className="xp-btn go" disabled={!name.trim() || busy}>Ort merken</button>
      </form>
      {note && <p className="xp-small" role="status">{note}</p>}
      <p className="xp-small">Orte bleiben nur auf dem Tablet. Wecker und Erinnerungen zu einer Uhrzeit stehen in deiner Uhr-App.</p>
    </Frame>
  );
}
