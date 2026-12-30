import { useState, type FormEvent } from 'react';
import { BookOpenCheck, CalendarDays, Plus, Trash2 } from 'lucide-react';
import { addTasks, DUE, readTasks, sayDue, saveTasks, stamp, type Task } from '../../lib/extras/tasks';
import type { PageProps } from './ExtraPage';
import { Drop, Frame, Sure } from './Frame';
import { MayNotify } from './MayNotify';

/** The day, or the time of it, has passed. */
export const overdue = (due: string, now = new Date()): boolean => (due.includes('T') ? due < stamp(now, true) : due < stamp(now, false));
/** By date; those without one come last, in the order you said them. */
export const byDue = (a: Task, b: Task): number => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.at - b.at;

function Due({ task, onSet }: { task: Task; onSet: (due?: string) => void }) {
  const [date, setDate] = useState(task.due?.slice(0, 10) ?? '');
  const [time, setTime] = useState(task.due?.slice(11) ?? '');
  const due = time ? `${date}T${time}` : date;
  return (
    <form style={{ padding: '10px 18px', display: 'flex', flexWrap: 'wrap', gap: 10 }} onSubmit={(e) => (e.preventDefault(), DUE.test(due) && onSet(due))}>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label={`Bis wann: ${task.text}`} autoFocus />
      <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label={`Uhrzeit: ${task.text}`} />
      <button className="xp-btn go" disabled={!DUE.test(due)}>Speichern</button>
      {task.due && <button type="button" className="xp-btn" onClick={() => onSet()}>Datum entfernen</button>}
    </form>
  );
}

export default function TasksPage({ onClose, show }: PageProps) {
  const [list, setList] = useState(readTasks);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [dating, setDating] = useState(''); // the task whose date is being set
  const keep = (next: Task[]) => (saveTasks(next) ? setNote('') : setNote('Das konnte ich nicht speichern, der Speicher ist voll.'), setList(readTasks()));
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const n = addTasks([text]);
    setNote(n < 0 ? 'Das konnte ich nicht speichern, der Speicher ist voll.' : n ? '' : 'Das steht schon auf deiner Liste.');
    if (n >= 0) setText('');
    setList(readTasks());
  };
  const setDue = (id: string, due?: string) => (setDating(''), keep(readTasks().map((x) => (x.id === id ? { ...x, due } : x))));
  const row = (t: Task) => (
    <li key={t.id}>
      <div className="xp-row">
        <label style={{ flex: 1, minWidth: 0, minHeight: 48, display: 'flex', alignItems: 'center', gap: 14, overflowWrap: 'anywhere' }}>
          <input type="checkbox" checked={!!t.done} onChange={() => keep(readTasks().map((x) => (x.id === t.id ? { ...x, done: x.done ? undefined : Date.now() } : x)))} />
          <span>
            <span style={t.done ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>{t.text}</span>
            {(t.due || t.subject) && (
              <small style={{ display: 'block', fontSize: 14, color: t.due && !t.done && overdue(t.due) ? '#ffb4a0' : 'var(--m)' }}>
                {[t.subject, t.due && `${!t.done && overdue(t.due) ? 'Überfällig: ' : ''}${sayDue(t.due)}`].filter(Boolean).join(', ')}
              </small>
            )}
          </span>
        </label>
        {!t.done && t.subject && <button className="xp-ico" onClick={() => show('homework', t.id)} aria-label={`Hausaufgabe „${t.text}“ öffnen`}><BookOpenCheck size={20} /></button>}
        {!t.done && <button className="xp-ico" onClick={() => setDating(dating === t.id ? '' : t.id)} aria-expanded={dating === t.id} aria-label={`Datum für „${t.text}“`}><CalendarDays size={20} /></button>}
        <Drop name={t.text} onYes={() => keep(readTasks().filter((x) => x.id !== t.id))} />
      </div>
      {dating === t.id && !t.done && <Due task={t} onSet={(due) => setDue(t.id, due)} />}
    </li>
  );
  const open = list.filter((t) => !t.done).sort(byDue);
  const done = list.filter((t) => t.done).sort((a, b) => b.done! - a.done!);
  return (
    <Frame title="Aufgaben" own onClose={onClose}>
      <MayNotify />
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
