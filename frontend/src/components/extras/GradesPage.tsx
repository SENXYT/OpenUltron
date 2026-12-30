/** Your grades: one card per subject, with what it adds up to, and a line to add one. */
import { useEffect, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { KEPT } from '../../lib/extras/keep';
import { stamp } from '../../lib/extras/tasks';
import { abitur, addGrade, asGrade, average, gradeShelf, KINDS, number, setCourse, standings, type Kind, type Standing } from '../../lib/school/grades';
import { sameSubject, subjects } from '../../lib/school/plan';
import type { PageProps } from './ExtraPage';
import { Drop, Frame } from './Frame';

const FULL = 'Das konnte ich nicht speichern, der Speicher ist voll.';
const day = (d: string) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}.`;

function Add({ names, first, onDone, onNo }: { names: string[]; first: string; onDone: () => void; onNo: () => void }) {
  const [subject, setSubject] = useState(first);
  const [other, setOther] = useState('');
  const [points, setPoints] = useState('');
  const [kind, setKind] = useState<Kind>('written');
  const [date, setDate] = useState(() => stamp(new Date(), false));
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const name = subject === '+' || !names.length ? other.trim().slice(0, 40) : subject;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!name || !points || !date) return;
    if (addGrade({ subject: name, points: Number(points), kind, day: date, ...(text.trim() && { text: text.trim().slice(0, 80) }) })) onDone();
    else setNote(FULL);
  };
  return (
    <form className="xp-ask xg-form" onSubmit={save}>
      {names.length > 0 && (
        <label>Fach<select value={subject} onChange={(e) => setSubject(e.target.value)} required><option value="">Wählen</option>{names.map((n) => <option key={n}>{n}</option>)}<option value="+">Anderes Fach</option></select></label>
      )}
      {(subject === '+' || !names.length) && <label>Name des Fachs<input value={other} onChange={(e) => setOther(e.target.value)} maxLength={40} /></label>}
      <label>Note<select value={points} onChange={(e) => setPoints(e.target.value)} required>
        <option value="">Wählen</option>
        {Array.from({ length: 16 }, (_, i) => 15 - i).map((p) => <option key={p} value={p}>{p} {p === 1 ? 'Punkt' : 'Punkte'} ({asGrade(p)})</option>)}
      </select></label>
      <label>Art<select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>{Object.entries(KINDS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      <label>Datum<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
      <label>Thema, wenn du magst<input value={text} onChange={(e) => setText(e.target.value)} maxLength={80} /></label>
      {note && <p role="alert">{note}</p>}
      <div><button className="xp-btn go" disabled={!name || !points}>Speichern</button><button type="button" className="xp-btn" onClick={onNo}>Abbrechen</button></div>
    </form>
  );
}

function Subject({ s, open, onOpen, onAdd }: { s: Standing; open: boolean; onOpen: () => void; onAdd: () => void }) {
  return (
    <li className="xp-card">
      <button className="xp-row xg-head" aria-expanded={open} onClick={onOpen}>
        <span>{s.subject}<small>{s.grades.length === 1 ? 'Eine Note' : `${s.grades.length} Noten`}{s.advanced ? ', Leistungskurs' : ''}</small></span>
        <b>{number(s.points)}<small>{asGrade(Math.round(s.points))}</small></b>
      </button>
      {open && (
        <>
          {s.grades.map((g) => (
            <div key={g.id} className="xp-row">
              <span>{g.points} {g.points === 1 ? 'Punkt' : 'Punkte'} ({asGrade(g.points)})<small>{[KINDS[g.kind], day(g.day), g.text].filter(Boolean).join(', ')}</small></span>
              <Drop name={`${s.subject}, ${g.points} Punkte`} onYes={() => gradeShelf.save(gradeShelf.read().filter((x) => x.id !== g.id))} />
            </div>
          ))}
          <label className="xp-row"><span>Leistungskurs<small>Zählt fürs Abi doppelt</small></span><input type="checkbox" checked={s.advanced} onChange={(e) => setCourse(s.subject, { advanced: e.target.checked })} /></label>
          <label className="xp-row"><span>Klausuren zählen<small>Der Rest zählt für Mündliches und Tests</small></span>
            <select value={s.written} onChange={(e) => setCourse(s.subject, { written: Number(e.target.value) })}>
              {[...new Set([0, 25, 30, 33, 40, 50, 60, 67, 70, 75, 100, s.written])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} %</option>)}
            </select>
          </label>
          <button className="xp-row xg-head" onClick={onAdd}><Plus size={20} aria-hidden /><span>Note in {s.subject} eintragen</span></button>
        </>
      )}
    </li>
  );
}

export default function GradesPage({ onClose }: PageProps) {
  const [, look] = useState(0);
  const [open, setOpen] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  useEffect(() => {
    const go = () => look((n) => n + 1);
    window.addEventListener(KEPT, go);
    return () => window.removeEventListener(KEPT, go);
  }, []);
  const all = standings();
  const [avg, abi] = [average(all), abitur(all)];
  const names = [...all.map((s) => s.subject), ...subjects().map((s) => s.name).filter((n) => !all.some((s) => sameSubject(s.subject, n)))].sort((a, b) => a.localeCompare(b, 'de'));
  return (
    <Frame title="Noten" own onClose={onClose}>
      {avg && abi && (
        <dl className="xg-sum">
          <div><dt>Schnitt</dt><dd>{number(avg.grade)}</dd></div>
          <div><dt>Punkte</dt><dd>{number(avg.points)}</dd></div>
          <div><dt>Abi, geschätzt</dt><dd>{abi.grade === null ? 'unter 300' : number(abi.grade)}</dd></div>
        </dl>
      )}
      {adding === null
        ? <button className="xp-btn go" onClick={() => setAdding('')}><Plus size={20} aria-hidden />Note eintragen</button>
        : <Add key={adding} names={names} first={adding} onDone={() => (setOpen(adding), setAdding(null))} onNo={() => setAdding(null)} />}
      {all.length ? <ul className="xg-list">{all.map((s) => <Subject key={s.subject} s={s} open={open === s.subject} onOpen={() => setOpen(open === s.subject ? '' : s.subject)} onAdd={() => setAdding(s.subject)} />)}</ul>
        : <p className="xp-small">Noch keine Noten. Du kannst sie auch sagen: „Ich habe 11 Punkte in der Mathe-Klausur“ oder „Ich habe eine 2 plus in Bio mündlich“.</p>}
      {abi && <p className="xp-small">Die Abi-Note ist geschätzt: als würde alles so weitergehen, etwa {abi.points} von 900 Punkten. Welche Kurse genau zählen, ist in jedem Bundesland anders.</p>}
      <style>{CSS}</style>
    </Frame>
  );
}
const CSS = `
.xp .xg-sum{display:flex;flex-wrap:wrap;gap:10px;margin:0}.xg-sum>div{flex:1 1 96px;padding:14px;border:1px solid var(--e);border-radius:20px;background:var(--c)}
.xg-sum dt{color:var(--m);font-size:14px}.xg-sum dd{margin:2px 0 0;font:500 28px/1.2 "Geist Variable",sans-serif;font-variant-numeric:tabular-nums}
.xp .xg-list label.xp-row{padding-right:18px}
.xg-list{display:flex;flex-direction:column;gap:12px}
.xp .xg-head{width:100%;border:0;background:none;text-align:left;padding-right:18px}.xg-list .xp-card>*+*{border-top:1px solid var(--e)}
.xg-head b{text-align:right;font:500 22px/1.2 "Geist Variable",sans-serif;font-variant-numeric:tabular-nums}
.xg-form label{display:flex;flex-direction:column;gap:6px;color:var(--m);font-size:14px}.xg-form :is(select,input){width:100%}
`;
