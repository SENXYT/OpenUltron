import { useState, type FormEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { addTasks, readTasks, saveTasks, type Task } from '../../lib/extras/tasks';
import type { PageProps } from './ExtraPage';
import { Frame, Sure } from './Frame';

export default function TasksPage({ onClose }: PageProps) {
  const [list, setList] = useState(readTasks);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const keep = (next: Task[]) => (saveTasks(next) ? setNote('') : setNote('Das konnte ich nicht speichern, der Speicher ist voll.'), setList(readTasks()));
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const n = addTasks([text]);
    setNote(n < 0 ? 'Das konnte ich nicht speichern, der Speicher ist voll.' : n ? '' : 'Das steht schon auf deiner Liste.');
    if (n >= 0) setText('');
    setList(readTasks());
  };
  const row = (t: Task) => (
    <li key={t.id} className="xp-row">
      <label style={{ flex: 1, minWidth: 0, minHeight: 44, display: 'flex', alignItems: 'center', gap: 14, overflowWrap: 'anywhere' }}>
        <input type="checkbox" checked={!!t.done} onChange={() => keep(readTasks().map((x) => (x.id === t.id ? { ...x, done: x.done ? undefined : Date.now() } : x)))} />
        <span style={t.done ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>{t.text}</span>
      </label>
      <button className="xp-ico" onClick={() => keep(readTasks().filter((x) => x.id !== t.id))} aria-label={`„${t.text}“ löschen`}><X size={20} /></button>
    </li>
  );
  const open = list.filter((t) => !t.done);
  const done = list.filter((t) => t.done).sort((a, b) => b.done! - a.done!);
  return (
    <Frame title="Aufgaben" onClose={onClose}>
      <form className="xp-line" onSubmit={add}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Neue Aufgabe" aria-label="Neue Aufgabe" maxLength={200} enterKeyHint="done" />
        <button className="xp-btn go" disabled={!text.trim()}><Plus size={20} aria-hidden />Dazu</button>
      </form>
      {note && <p className="xp-small" role="status">{note}</p>}
      {open.length ? <ul className="xp-card" aria-label="Offen">{open.map(row)}</ul> : <p className="xp-small">{done.length ? 'Alles erledigt.' : 'Noch nichts da. Du kannst auch sagen: „Setz Milch auf die Liste“, „Was steht auf meiner Liste?“ oder „Hak Milch ab“.'}</p>}
      {done.length > 0 && (
        <>
          <h3>Erledigt</h3>
          <ul className="xp-card" aria-label="Erledigt">{done.map(row)}</ul>
          <Sure name="Erledigte löschen" icon={<Trash2 size={20} aria-hidden />} ask="Alles Erledigte wird gelöscht. Das geht nicht rückgängig." yes="Ja, löschen" onYes={() => keep(readTasks().filter((t) => !t.done))} />
        </>
      )}
    </Frame>
  );
}
