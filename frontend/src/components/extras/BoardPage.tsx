/** A photo of the board becomes a clean note, in the folder of the subject you just had. */
import { useEffect, useRef, useState } from 'react';
import { NotebookText, RotateCcw, X } from 'lucide-react';
import { boardNote } from '../../lib/school/solve';
import { dataUrl } from '../../lib/school/files';
import { subjectNow } from '../../lib/school/subjects';
import { stamp } from '../../lib/extras/tasks';
import { clearSteps, stepsDone, useSteps } from '../../lib/steps';
import type { PageProps } from './ExtraPage';
import { Frame, Sure } from './Frame';
import { PaperOut } from './PaperOut';
import { Photos, type Shown } from './Photos';
import { SubjectField } from './SubjectField';

type Shot = Shown & { file: Blob };
type Kept = { photos: Shot[]; text: string; subject: string; at: number; filed?: boolean };
const EMPTY: Kept = { photos: [], text: '', subject: '', at: 0 };
let kept = EMPTY; // closing the page by mistake loses nothing; what is filed doesn't come back

export default function BoardPage({ onClose, ai, ask }: PageProps) {
  const [s, setS] = useState<Kept>(() => (kept.photos.length && !kept.filed ? kept : { ...EMPTY, subject: subjectNow(new Date()) }));
  const [busy, setBusy] = useState<AbortController | null>(null);
  const [note, setNote] = useState('');
  const steps = useSteps();
  const here = useRef<AbortController | null>(null);
  const set = (patch: Partial<Kept>) => setS((was) => (kept = { ...was, filed: false, ...patch }));
  useEffect(() => () => here.current?.abort(), []);

  const add = async (photos: { name: string; file: Blob }[]) => {
    const fresh = photos.map((p) => ({ id: crypto.randomUUID(), ...p, url: URL.createObjectURL(p.file) }));
    // The lesson counts when you took the photo, not when you file it.
    setS((was) => (kept = { ...was, at: was.at || Date.now(), subject: was.subject || subjectNow(new Date()), photos: [...was.photos, ...fresh] }));
  };
  const drop = (id: string) => {
    const gone = s.photos.find((p) => p.id === id);
    if (gone) URL.revokeObjectURL(gone.url);
    set({ photos: s.photos.filter((p) => p.id !== id) });
  };
  const read = async () => {
    const stop = new AbortController();
    here.current = stop;
    setBusy(stop);
    setNote('');
    clearSteps();
    try {
      const got = await boardNote(ai, await Promise.all(s.photos.map((p) => dataUrl(p.file))), s.subject, stop.signal);
      if (stop.signal.aborted) return setNote('Abgebrochen.');
      if (!got.text) return setNote(got.why);
      set({ text: got.text });
      if (got.cut) setNote('Die Notiz hört vielleicht zu früh auf. Schau unten nach, ob etwas fehlt.');
    } catch {
      setNote('Das hat nicht geklappt. Versuch es noch einmal.');
    } finally {
      stepsDone();
      setBusy(null);
    }
  };
  const fresh = () => {
    s.photos.forEach((p) => URL.revokeObjectURL(p.url));
    kept = EMPTY;
    setS({ ...EMPTY, subject: subjectNow(new Date()) });
    setNote('');
  };
  const [head, ...rest] = s.text.split('\n');
  const now = steps[steps.length - 1];

  return (
    <Frame title="Tafelfoto" onClose={onClose}>
      <style>{CSS}</style>
      {!s.photos.length && <p className="xp-small">Mach ein Foto von der Tafel. Ultron schreibt es sauber auf und legt es mit dem Foto in den Ordner des Faches.</p>}
      <Photos list={s.photos} busy={!!busy} first onAdd={add} onDrop={drop} onNote={setNote} />
      <div className="xb-subject"><SubjectField key={s.at} value={s.subject} onChange={(subject) => set({ subject })} /></div>
      {busy ? (
        <div className="xp-ask" role="status">
          <p>{now?.text ?? 'Ich lese die Tafel'} …</p>
          <div><button className="xp-btn" onClick={() => busy.abort()}><X size={20} aria-hidden />Abbrechen</button></div>
        </div>
      ) : s.text ? (
        <div className="xp-line">
          <Sure name="Noch einmal lesen" icon={<RotateCcw size={20} aria-hidden />} ask="Der Text unten wird durch einen neuen ersetzt." yes="Ja, neu lesen" onYes={() => void read()} />
          <Sure name="Neues Tafelfoto" ask="Fotos und Text verschwinden hier. Was abgelegt ist, bleibt." yes="Ja, neu anfangen" onYes={fresh} />
        </div>
      ) : (
        <button className="xp-btn go" disabled={!s.photos.length} onClick={() => void read()}><NotebookText size={20} aria-hidden />Notiz machen</button>
      )}
      {note && <p role="status">{note}</p>}
      {s.text && (
        <>
          <textarea className="xb-text" value={s.text} disabled={!!busy} onChange={(e) => set({ text: e.target.value })} aria-label="Notiz" rows={Math.min(18, Math.max(6, s.text.split('\n').length + 1))} />
          <PaperOut subject={s.subject} title={rest.join('').trim() ? head : ''} text={rest.join('').trim() ? rest.join('\n').trim() : s.text} kind="Tafel" day={stamp(new Date(s.at || Date.now()), false)} about={head || 'Notiz'}
            photos={() => s.photos.map((p) => p.file)} busy={!!busy} onSaved={() => set({ filed: true })} onHand={() => ask('Öffne meine Handschrift')} />
          <p className="xp-small">Die Fotos kommen auf die letzten Seiten der PDF.</p>
        </>
      )}
    </Frame>
  );
}

const CSS = `
.xb-subject{display:flex;flex-wrap:wrap;gap:10px}.xb-subject>*{flex:1 1 200px}
.xb-text{resize:vertical;user-select:text;-webkit-user-select:text}
`;
