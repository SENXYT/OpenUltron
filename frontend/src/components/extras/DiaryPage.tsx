/** Your diary: read, search, write, change, delete, and take a copy with you. */
import { DEVICE } from '../../lib/device';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, Pencil, Plus, Share2, Trash2 } from 'lucide-react';
import { dayName, newEntry, NOT_SAVED } from '../../lib/extras/diary';
import { clearEntries, deleteEntry, loadEntries, onDiary, putEntry, type Entry } from '../../lib/extras/diaryStore';
import { base64, saveFile, shareFiles, type Out } from '../../lib/hand/share';
import type { PageProps } from './ExtraPage';
import { Frame, Sure } from './Frame';

const clock = (at: number) => new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const pad = (n: number) => String(n).padStart(2, '0');
export const exportName = (now = new Date()) => `Tagebuch ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.txt`;
/** Everything, oldest first, as you would read it. */
export const exportText = (list: Entry[]) =>
  [...list].sort((a, b) => a.at - b.at)
    .map((e) => `${new Date(e.at).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${clock(e.at)} Uhr${e.mood ? `, Stimmung ${e.mood} von 5` : ''}\n${e.text}\n`)
    .join('\n');

/** The entries that have all the words, by day, newest first. */
export function byDay(list: Entry[], search: string, now = new Date()): [string, Entry[]][] {
  const want = search.toLocaleLowerCase('de').split(/\s+/).filter(Boolean);
  const days = new Map<string, Entry[]>();
  for (const e of [...list].sort((a, b) => b.at - a.at)) {
    const day = dayName(e.at, now);
    const text = `${e.text} ${day}`.toLocaleLowerCase('de');
    if (!want.every((w) => text.includes(w))) continue;
    days.set(day, [...(days.get(day) ?? []), e]);
  }
  return [...days];
}

type ListProps = { days: [string, Entry[]][]; editing: Entry | null; onEdit: (e: Entry | null) => void; onSave: (e: Entry) => void; onDelete: (id: string) => void };
export function DiaryList({ days, editing, onEdit, onSave, onDelete }: ListProps) {
  return days.map(([day, list]) => (
    <div key={day} className="dy-day">
      <h3>{day.charAt(0).toUpperCase() + day.slice(1)}</h3>
      <ul className="xp-card" aria-label={day}>
        {list.map((e) => (
          <li key={e.id} className="dy-entry">
            <p className="xp-small">{clock(e.at)} Uhr{e.kind === 'evening' && ' · Abend-Check'}{e.mood ? ` · Stimmung ${e.mood} von 5` : ''}</p>
            {editing?.id === e.id ? (
              <>
                <textarea rows={4} autoFocus aria-label="Eintrag bearbeiten" value={editing.text} onChange={(x) => onEdit({ ...editing, text: x.target.value })} />
                <div className="xp-line">
                  <button className="xp-btn go" disabled={!editing.text.trim()} onClick={() => onSave({ ...editing, text: editing.text.trim() })}>Speichern</button>
                  <button className="xp-btn" onClick={() => onEdit(null)}>Abbrechen</button>
                </div>
              </>
            ) : (
              <>
                <p className="dy-text">{e.text}</p>
                <div className="xp-line">
                  <button className="xp-btn" onClick={() => onEdit(e)}><Pencil size={18} aria-hidden />Bearbeiten</button>
                  <Sure name="Löschen" icon={<Trash2 size={18} aria-hidden />} ask="Diesen Eintrag löschen? Das geht nicht rückgängig." yes="Ja, löschen" onYes={() => onDelete(e.id)} />
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  ));
}

export default function DiaryPage({ onClose }: PageProps) {
  const [list, setList] = useState<Entry[] | null>(null);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Entry | null>(null);
  const [sharing, setSharing] = useState(false);
  const [note, setNote] = useState('');

  const load = useCallback(() => loadEntries().then(setList, () => setNote('Ich komme gerade nicht an dein Tagebuch.')), []);
  useEffect(() => {
    void load();
    return onDiary(load);
  }, [load]);

  const change = (act: Promise<void>, failed: string, done?: () => void) => void act.then(() => (setNote(''), done?.()), () => setNote(failed));
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) change(putEntry(newEntry(text.trim())), NOT_SAVED, () => setText(''));
  };
  const file = async (): Promise<Out> => ({ name: exportName(), mime: 'text/plain', data: await base64(new Blob([exportText(await loadEntries())], { type: 'text/plain' })) });
  const failed = (e: unknown) => setNote(typeof e === 'string' ? e : 'Das hat nicht geklappt.');
  const save = () => void file().then(saveFile).then((r) => setNote(`Gespeichert in ${r.where}.`), failed);
  const share = () => (setSharing(false), void file().then((f) => shareFiles([f], '')).then(() => setNote(''), failed));

  const days = byDay(list ?? [], search);
  return (
    <Frame title="Tagebuch" own onClose={onClose}>
      <style>{CSS}</style>
      <p className="xp-small">Bleibt nur auf diesem {DEVICE}. Löschst du die App, ist es weg: Sichere es ab und zu als Datei.</p>
      <form className="dy-new" onSubmit={add}>
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Neuer Eintrag" aria-label="Neuer Eintrag" />
        <button className="xp-btn go" disabled={!text.trim()}><Plus size={20} aria-hidden />Eintragen</button>
      </form>
      {note && <p className="xp-small" role="status">{note}</p>}
      {!!list?.length && <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Suchen" aria-label="Im Tagebuch suchen" />}
      {list && !list.length && <p className="xp-small">Noch nichts da. Du kannst auch sagen: „Tagebuch: Heute war ein guter Tag“, „Neuer Tagebucheintrag“ oder „Abend-Check“.</p>}
      {!!list?.length && !days.length && <p className="xp-small">Nichts gefunden.</p>}
      <DiaryList
        days={days}
        editing={editing}
        onEdit={setEditing}
        onSave={(e) => change(putEntry(e), NOT_SAVED, () => setEditing(null))}
        onDelete={(id) => change(deleteEntry(id), 'Das Löschen hat nicht geklappt.')}
      />
      {!!list?.length && (
        <>
          <div className="xp-line">
            <button className="xp-btn" onClick={save}><Download size={20} aria-hidden />Als Datei sichern</button>
            <button className="xp-btn" onClick={() => setSharing(true)}><Share2 size={20} aria-hidden />Teilen</button>
          </div>
          {sharing && (
            <div className="xp-ask" role="alertdialog" aria-label="Teilen">
              <p>Alle Einträge gehen dann an die App, die du wählst. Damit können sie das {DEVICE} verlassen.</p>
              <div>
                <button className="xp-btn go" onClick={share}>Trotzdem teilen</button>
                <button className="xp-btn" autoFocus onClick={() => setSharing(false)}>Abbrechen</button>
              </div>
            </div>
          )}
          <Sure name="Alles löschen" icon={<Trash2 size={20} aria-hidden />} ask="Das ganze Tagebuch wird gelöscht. Das geht nicht rückgängig." yes="Ja, alles löschen" onYes={() => change(clearEntries(), 'Das Löschen hat nicht geklappt.')} />
        </>
      )}
    </Frame>
  );
}

const CSS = `
.dy-new{display:flex;flex-direction:column;align-items:flex-start;gap:10px}.dy-new textarea{width:100%;resize:vertical}
.dy-day{display:flex;flex-direction:column;gap:10px}
.dy-entry{display:flex;flex-direction:column;gap:10px;padding:14px 18px}.dy-entry .xp-line{align-items:flex-start}.dy-entry textarea{width:100%;resize:vertical}
.dy-text{white-space:pre-wrap;overflow-wrap:anywhere;font-size:17px}
`;
