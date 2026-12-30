/** Write with the pen or take a photo; an AI reads it. Then it is text, tasks or appointments, whatever you tap. */
import { DEVICE } from '../../lib/device';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { CalendarPlus, Copy, FileText, ImagePlus, ListTodo, ScanText, Trash2, Undo2 } from 'lucide-react';
import { askAdd } from '../../lib/extras/calendar';
import { cleanRead, eventsIn, linesOf, READ_ASK, type Aim, type Found } from '../../lib/extras/read';
import { addTasks } from '../../lib/extras/tasks';
import type { Answer } from '../../lib/extras/types';
import { sayWhen } from '../../lib/extras/when';
import { copyText, write } from '../../lib/write';
import type { PageProps } from './ExtraPage';
import { Frame } from './Frame';
import { PenPad, picture, type Line } from './PenPad';

const OWN = 'ultron.phone.readOwn';
let kept: { lines: Line[]; text: string } = { lines: [], text: '' }; // closing the page by mistake loses nothing

/** A photo, small enough to send. */
async function photo(file: File): Promise<string> {
  const image = await createImageBitmap(file);
  const by = Math.min(1, 1600 / Math.max(image.width, image.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(image.width * by), height: Math.round(image.height * by) });
  c.getContext('2d')!.drawImage(image, 0, 0, c.width, c.height);
  image.close();
  return c.toDataURL('image/jpeg', 0.88);
}

export default function ReadPage({ arg, onClose, ai, gemma, show }: PageProps) {
  const [lines, setLines] = useState(kept.lines);
  const [shot, setShot] = useState('');
  const [text, setText] = useState(kept.text);
  const [own, setOwn] = useState(() => localStorage.getItem(OWN) === '1');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [aim, setAim] = useState<Aim>((arg as Aim) || 'text');
  const [off, setOff] = useState<ReadonlySet<string>>(new Set()); // lines you don't want on the list
  const [open, setOpen] = useState<{ key: string; answer: Answer } | null>(null);
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const file = useRef<HTMLInputElement>(null);
  const here = useRef(true);
  useEffect(() => () => void (here.current = false), []);
  useEffect(() => void (kept = { lines, text }), [lines, text]);

  const readIt = async () => {
    setBusy(true);
    setNote('');
    const reply = own && !(await gemma()) ? null : await ai(READ_ASK, { own, image: shot || picture(lines) });
    if (!here.current) return;
    setBusy(false);
    if (reply === null) return setNote(`Gemma ist noch nicht auf dem ${DEVICE}. Lade es unter Einstellungen, KI und Schlüssel, oder schalte „Nur auf dem ${DEVICE}“ aus.`);
    if (!reply.trim()) return setNote(own ? 'Gemma konnte das nicht lesen.' : 'Gerade konnte keine KI das Bild lesen. Am besten geht es mit einem kostenlosen Google-Schlüssel: Einstellungen, KI und Schlüssel.');
    const got = cleanRead(reply);
    if (!got) return setNote('Ich sehe auf dem Bild keine Schrift.');
    setText(got);
    setOff(new Set());
    setAdded(new Set());
    setOpen(null);
  };
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) void photo(f).then((p) => (setShot(p), setNote('')), () => setNote('Dieses Bild kann ich nicht öffnen.'));
  };
  const todo = linesOf(text);
  const events = eventsIn(text);
  const keyOf = (e: Found) => `${e.title}${e.start.getTime()}`;
  const answer = async (said: string) => {
    if (!open?.answer.next) return;
    setOpen(null); // a second tap must not add it twice
    const got = await open.answer.next(said, { own: true, signal: new AbortController().signal, ai, gemma, show });
    if (!here.current) return;
    setOpen(got?.next ? { key: open.key, answer: got } : null);
    setNote(got && !got.next ? got.said : '');
    if (said === 'Ja' && got && !got.next && /eingetragen/i.test(got.said)) setAdded(new Set([...added, open.key]));
  };

  return (
    <Frame title="Handschrift lesen" own={own} onClose={onClose}>
      <style>{CSS}</style>
      <input ref={file} type="file" accept="image/*" hidden onChange={pick} />
      {shot ? <img className="xr-shot" src={shot} alt="Dein Foto" /> : <PenPad lines={lines} onLines={setLines} />}
      <div className="xp-line">
        <button className="xp-btn go" disabled={busy || (!shot && !lines.length)} onClick={() => void readIt()}><ScanText size={20} aria-hidden />{busy ? 'Ich lese …' : 'Lesen'}</button>
        <button className="xp-btn" disabled={busy} onClick={() => file.current?.click()}><ImagePlus size={20} aria-hidden />Foto nehmen</button>
        {shot ? (
          <button className="xp-btn" disabled={busy} onClick={() => setShot('')}><Trash2 size={20} aria-hidden />Foto weg</button>
        ) : (
          <>
            <button className="xp-btn" disabled={busy || !lines.length} onClick={() => setLines(lines.slice(0, -1))}><Undo2 size={20} aria-hidden />Strich zurück</button>
            <button className="xp-btn" disabled={busy || !lines.length} onClick={() => setLines([])}><Trash2 size={20} aria-hidden />Blatt leeren</button>
          </>
        )}
      </div>
      <label className="xp-card xp-row">
        <span>Nur auf dem {DEVICE} lesen<small>{own ? 'Gemma liest. Das Bild bleibt hier, dauert aber länger und ist ungenauer.' : 'Aus: Nur dieses Bild geht an deine Online-KI. Das ist schneller und genauer.'}</small></span>
        <input type="checkbox" role="switch" checked={own} onChange={(e) => (setOwn(e.target.checked), localStorage.setItem(OWN, e.target.checked ? '1' : '0'))} />
      </label>
      {note && <p role="status">{note}</p>}
      {text && (
        <>
          <textarea className="xr-text" value={text} onChange={(e) => setText(e.target.value)} aria-label="Gelesener Text" rows={Math.min(12, text.split('\n').length + 1)} />
          <div className="xr-tabs" role="group" aria-label="Was soll daraus werden?">
            {([['text', 'Text'], ['tasks', 'Aufgaben'], ['events', 'Termine']] as const).map(([k, name]) => <button key={k} aria-pressed={aim === k} onClick={() => setAim(k)}>{name}</button>)}
          </div>
          {aim === 'text' && (
            <div className="xp-line">
              <button className="xp-btn go" onClick={() => void copyText(text).then((ok) => setNote(ok ? 'Kopiert.' : 'Kopieren ging nicht.'))}><Copy size={20} aria-hidden />Kopieren</button>
              <button className="xp-btn" disabled={busy} onClick={() => { setBusy(true); void write({ app: 'notes', text }, async () => '', new AbortController().signal).then((r) => (setBusy(false), setNote(r.said))); }}><FileText size={20} aria-hidden />In Notes schreiben</button>
            </div>
          )}
          {aim === 'tasks' && (todo.length ? (
            <>
              <ul className="xp-card">
                {todo.map((t, i) => (
                  <li key={`${i}${t}`}><label className="xp-row"><input type="checkbox" checked={!off.has(t)} onChange={() => { const next = new Set(off); if (!next.delete(t)) next.add(t); setOff(next); }} /><span>{t}</span></label></li>
                ))}
              </ul>
              <div className="xp-line">
                <button className="xp-btn go" disabled={todo.every((t) => off.has(t))} onClick={() => { const n = addTasks(todo.filter((t) => !off.has(t))); setNote(n < 0 ? 'Das konnte ich nicht speichern, der Speicher ist voll.' : n ? `${n === 1 ? 'Eine Aufgabe steht' : `${n} Aufgaben stehen`} jetzt auf deiner Liste.` : 'Das steht schon alles auf deiner Liste.'); }}><ListTodo size={20} aria-hidden />Auf meine Liste</button>
                <button className="xp-btn" onClick={() => show('tasks')}>Liste zeigen</button>
              </div>
            </>
          ) : <p className="xp-small">Ich finde keine Aufgaben. Jede Zeile wird eine.</p>)}
          {aim === 'events' && (events.length ? (
            <ul className="xp-card">
              {events.map((e) => (
                <li key={keyOf(e)}>
                  <div className="xp-row">
                    <span>{e.title}<small>{sayWhen(e.start, e.allDay)}</small></span>
                    {added.has(keyOf(e)) ? <small>Eingetragen</small> : <button className="xp-btn" onClick={() => void askAdd(e).then((a) => (a.next ? setOpen({ key: keyOf(e), answer: a }) : (setOpen(null), setNote(a.said))))}><CalendarPlus size={20} aria-hidden />Eintragen</button>}
                  </div>
                  {open?.key === keyOf(e) && (
                    <div className="xr-sure" role="alertdialog" aria-label="Termin eintragen?">
                      <p>{open.answer.said}</p>
                      <div className="xp-line"><button className="xp-btn go" onClick={() => void answer('Ja')}>Ja</button><button className="xp-btn" onClick={() => setOpen(null)}>Nein</button></div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : <p className="xp-small">Ich finde keine Termine. Schreib den Tag dazu, zum Beispiel „Freitag 15 Uhr Zahnarzt“.</p>)}
        </>
      )}
    </Frame>
  );
}

const CSS = `
.xr-pad{display:block;height:clamp(240px,46dvh,620px);border-radius:20px;background:#fbf7f1 repeating-linear-gradient(#0000 0 51px,#cfd8e6 51px 52px);touch-action:none;user-select:none;-webkit-user-select:none}
.xr-shot{max-height:50dvh;object-fit:contain;border-radius:20px;background:#000}
.xr-text{resize:vertical;user-select:text;-webkit-user-select:text}
.xr-tabs{display:flex;padding:4px;border-radius:28px;background:rgba(255,255,255,.07)}
.xr-tabs button{flex:1;min-height:48px;padding:0 10px;border:0;border-radius:24px;background:none;color:var(--m);font-size:15px}
.xr-tabs button[aria-pressed=true]{background:var(--t);color:#1a0505}
.xr-sure{display:flex;flex-direction:column;gap:12px;padding:4px 18px 16px}
`;
