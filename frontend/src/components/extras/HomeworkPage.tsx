/** Your homework: the list, and for each what it needs, photos of the pages, the solution, and the solution as a page of yours. */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCheck, ChevronRight, Mic, Plus, RotateCcw, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import { KEPT, tellKept } from '../../lib/extras/keep';
import { hearWish } from '../../lib/extras/homework';
import { DUE, readTasks, saveTasks, sayDue, type Task } from '../../lib/extras/tasks';
import type { Ctx } from '../../lib/extras/types';
import { dataUrl, dropFile, getFile, putFile } from '../../lib/school/files';
import { shortOf } from '../../lib/school/filing';
import { addHomework, dropGone, homeworkList, setWork, workOf, type Photo } from '../../lib/school/homework';
import { askNeeds, solve } from '../../lib/school/solve';
import { nextDay } from '../../lib/school/subjects';
import { clearSteps, step, stepsDone, useSteps } from '../../lib/steps';
import type { PageProps } from './ExtraPage';
import { Frame, Sure } from './Frame';
import { PaperOut } from './PaperOut';
import { Photos, type Shown } from './Photos';
import { SubjectField } from './SubjectField';
import { byDue, overdue } from './TasksPage';

const FULL = 'Das konnte ich nicht speichern, der Speicher ist voll.';

// He goes on when you leave the page, and tells it with KEPT.
let job: { id: string; stop: AbortController } | null = null;
const notes = new Map<string, string>(); // what to say about the last try
const say = (id: string, note: string) => (note ? notes.set(id, note) : notes.delete(id), tellKept());

async function solveIt(id: string, ai: Ctx['ai'], wish?: string): Promise<void> {
  const task = readTasks().find((t) => t.id === id);
  if (job || !task) return;
  const stop = new AbortController();
  job = { id, stop };
  clearSteps();
  step('Ich sehe mir die Aufgabe an');
  say(id, '');
  let note = '';
  try {
    const work = workOf(id);
    const photos: string[] = [];
    for (const p of work.photos) {
      const file = await getFile(p.id);
      if (!file) throw new Error('lost');
      photos.push(await dataUrl(file));
    }
    const got = await solve(ai, { text: task.text, subject: task.subject ?? '' }, photos, { signal: stop.signal, ...(wish && work.solution && { before: work.solution, wish }) });
    if (stop.signal.aborted) note = 'Abgebrochen.';
    else if (!readTasks().some((t) => t.id === id)) return; // deleted meanwhile
    else if (!got.text) {
      note = got.missing ? `Ohne das kann ich sie nicht lösen: ${got.missing}` : got.why;
      if (got.missing && got.missing.length <= 80) setWork(id, { needs: got.missing.replace(/\.$/, '') });
    } else if (!setWork(id, { solution: got.text, solvedAt: Date.now(), saved: undefined })) note = FULL;
    else note = [got.missing && `Mir hat etwas gefehlt: ${got.missing}`, got.cut && 'Die Lösung hört vielleicht zu früh auf. Schau unten nach, ob etwas fehlt.'].filter(Boolean).join(' ');
  } catch (e) {
    note = (e as Error).message === 'lost' ? 'Eines der Fotos ist nicht mehr da. Entferne es und mach es noch einmal.' : 'Das hat nicht geklappt. Versuch es noch einmal.';
  } finally {
    job = null;
    stepsDone();
    say(id, note);
  }
}

function useKept(): void {
  const [, look] = useState(0);
  useEffect(() => {
    const f = () => look((n) => n + 1);
    window.addEventListener(KEPT, f);
    return () => window.removeEventListener(KEPT, f);
  }, []);
}

export default function HomeworkPage({ arg, onClose, ai, ask, talk, back }: PageProps) {
  useKept();
  const [id, now] = arg.split(' ');
  const [open, setOpen] = useState(id);
  const task = homeworkList().find((t) => t.id === open);
  const inside = !!task;
  useEffect(() => {
    back.current = inside ? () => setOpen('') : null; // from one of them back to the list
    return () => void (back.current = null);
  }, [back, inside]);
  useEffect(() => {
    if (now === 'solve' && !workOf(id).solution) void solveIt(id, ai);
  }, []);
  return task ? <One key={task.id} task={task} ai={ai} talk={talk} onHand={() => ask('Öffne meine Handschrift')} onBack={() => setOpen('')} /> : <List onOpen={setOpen} onClose={onClose} />;
}

// -------------------------------------------------------------------- the list
function List({ onOpen, onClose }: { onOpen: (id: string) => void; onClose: () => void }) {
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState('');
  const all = homeworkList();
  const open = all.filter((t) => !t.done).sort(byDue);
  const done = all.filter((t) => t.done).sort((a, b) => b.done! - a.done!);
  const tick = (t: Task) => setNote(saveTasks(readTasks().map((x) => (x.id === t.id ? { ...x, done: x.done ? undefined : Date.now() } : x))) ? '' : FULL);
  const row = (t: Task) => {
    const work = workOf(t.id);
    const late = !t.done && !!t.due && overdue(t.due);
    return (
      <li key={t.id} className="xh-row">
        <label><input type="checkbox" checked={!!t.done} onChange={() => tick(t)} aria-label={`„${shortOf(t.text)}“ erledigt`} /></label>
        <button onClick={() => onOpen(t.id)}>
          <span>
            <small>{t.subject}{work.solution ? ', schon gelöst' : work.photos.length ? `, ${work.photos.length === 1 ? 'ein Foto' : `${work.photos.length} Fotos`}` : ''}</small>
            <b style={t.done ? { textDecoration: 'line-through', opacity: 0.6 } : undefined}>{t.text}</b>
            <small style={late ? { color: '#ffb4a0' } : undefined}>{t.due ? `${late ? 'Überfällig: ' : ''}${sayDue(t.due)}` : 'ohne Datum'}</small>
          </span>
          <ChevronRight size={20} aria-hidden />
        </button>
      </li>
    );
  };
  return (
    <Frame title="Hausaufgaben" onClose={onClose}>
      <style>{CSS}</style>
      {adding ? <Add onDone={(said) => (setAdding(false), setNote(said))} onStop={() => setAdding(false)} /> : <button className="xp-btn go" onClick={() => (setAdding(true), setNote(''))}><Plus size={20} aria-hidden />Hausaufgabe dazu</button>}
      {note && <p className="xp-small" role="status">{note}</p>}
      {open.length ? <ul className="xp-card" aria-label="Offen">{open.map(row)}</ul> : <p className="xp-small">{done.length ? 'Alles erledigt.' : 'Noch nichts da. Aus WebUntis kommen sie von selbst. Du kannst auch sagen: „Ich habe in Mathe S. 42 Nr. 3 auf, bis morgen“.'}</p>}
      {done.length > 0 && (
        <>
          <h3>Erledigt</h3>
          <ul className="xp-card" aria-label="Erledigt">{done.slice(0, 30).map(row)}</ul>
        </>
      )}
    </Frame>
  );
}

function Add({ onDone, onStop }: { onDone: (said: string) => void; onStop: () => void }) {
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [due, setDue] = useState('');
  const [mine, setMine] = useState(false); // you chose the day yourself
  const [note, setNote] = useState('');
  const day = mine ? due : (subject.trim() && nextDay(subject)) || '';
  const add = (e: FormEvent) => {
    e.preventDefault();
    const got = addHomework({ subject, text, ...(DUE.test(day) && { due: day }) });
    if (!got) return setNote(FULL);
    onDone(got.fresh ? '' : 'Das steht schon da.');
  };
  return (
    <form className="xp-ask" onSubmit={add}>
      <div className="xh-line"><SubjectField value={subject} onChange={setSubject} /></div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Was hast du auf? Zum Beispiel: S. 42 Nr. 3" aria-label="Was hast du auf?" rows={2} maxLength={1500} />
      <label>Bis wann{!mine && day ? ' (die nächste Stunde)' : ''}
        <input type="date" value={day} onChange={(e) => (setMine(true), setDue(e.target.value))} />
      </label>
      {note && <p role="status">{note}</p>}
      <div>
        <button className="xp-btn go" disabled={!subject.trim() || !/[\p{L}\p{N}]/u.test(text)}>Speichern</button>
        <button type="button" className="xp-btn" onClick={onStop}>Abbrechen</button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------- one of them
function One({ task, ai, talk, onHand, onBack }: { task: Task; ai: Ctx['ai']; talk: PageProps['talk']; onHand: () => void; onBack: () => void }) {
  const work = workOf(task.id);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState(work.needs === undefined);
  const busy = job?.id === task.id;
  const other = !!job && !busy;
  const mine = useRef(new Map<string, string>());

  useEffect(() => {
    let over = false;
    const stop = new AbortController();
    if (work.needs === undefined)
      void askNeeds(ai, { text: task.text, subject: task.subject ?? '' }, stop.signal).then((needs) => {
        if (over) return;
        setAsking(false);
        if (needs !== undefined && workOf(task.id).needs === undefined) setWork(task.id, { needs });
      });
    const all = mine.current;
    return () => {
      over = true;
      stop.abort();
      for (const u of all.values()) URL.revokeObjectURL(u);
      all.clear();
    };
  }, []);
  const ids = work.photos.map((p) => p.id).join(' ');
  useEffect(() => {
    for (const { id } of work.photos)
      if (!mine.current.has(id))
        void getFile(id).then((f) => {
          if (!f || mine.current.has(id)) return;
          mine.current.set(id, URL.createObjectURL(f));
          setUrls(Object.fromEntries(mine.current));
        }, () => undefined);
  }, [ids]);

  const add = async (photos: { name: string; file: Blob }[]) => {
    const fresh: Photo[] = [];
    try {
      for (const p of photos) {
        const id = crypto.randomUUID();
        await putFile(id, p.file);
        fresh.push({ id, name: p.name, at: Date.now() });
      }
      if (!setWork(task.id, { photos: [...workOf(task.id).photos, ...fresh] })) throw new Error('full');
    } catch {
      for (const f of fresh) if (!workOf(task.id).photos.some((p) => p.id === f.id)) void dropFile(f.id).catch(() => undefined);
      setNote(FULL);
    }
  };
  const drop = (id: string) => {
    if (setWork(task.id, { photos: workOf(task.id).photos.filter((p) => p.id !== id) })) void dropFile(id).catch(() => undefined);
    else setNote(FULL);
  };
  const remove = () => {
    if (!saveTasks(readTasks().filter((t) => t.id !== task.id))) return setNote(FULL);
    job?.id === task.id && job.stop.abort();
    void dropGone();
    onBack();
  };
  const shown: Shown[] = work.photos.map((p) => ({ id: p.id, name: p.name, url: urls[p.id] ?? '' }));
  const said = notes.get(task.id);
  const missing = !!work.needs && !work.photos.length;

  return (
    <Frame title={task.subject || 'Hausaufgabe'} onClose={onBack}>
      <style>{CSS}</style>
      <div className="xh-task">
        <p>{task.text}</p>
        <p className="xp-small">{[task.due && `${!task.done && overdue(task.due) ? 'Überfällig: ' : ''}${sayDue(task.due)}`, task.untis && 'aus WebUntis', task.done && 'erledigt'].filter(Boolean).join(', ')}</p>
      </div>
      <p role="status">{work.needs ? <>Dafür brauche ich: <b>{work.needs}</b></> : work.needs === '' ? 'Dafür brauche ich kein Foto. Du kannst aber eins dazulegen.' : asking ? 'Ich überlege, was ich dafür brauche …' : 'Steht die Aufgabe in einem Buch, dann zeig mir die Seite.'}</p>
      <Photos list={shown} busy={busy} first={missing} onAdd={add} onDrop={drop} onNote={setNote} />
      {!work.solution && !busy && (
        <button className={missing ? 'xp-btn' : 'xp-btn go'} disabled={other} onClick={() => void solveIt(task.id, ai)}><Sparkles size={20} aria-hidden />{missing ? 'Ohne Foto lösen' : 'Lösen'}</button>
      )}
      {busy && <Working onStop={() => job?.stop.abort()} />}
      {other && <p className="xp-small">Ich löse gerade eine andere Hausaufgabe. Warte kurz, dann kann ich diese lösen.</p>}
      {note && <p role="status">{note}</p>}
      {said && !busy && <p role="status" className="xh-said">{said}</p>}
      {work.solution && <Solution key={work.solvedAt} task={task} text={work.solution} saved={work.saved} busy={busy} blocked={other} ai={ai} talk={talk} onHand={onHand} onNote={setNote} />}
      <div className="xp-line xh-end">
        <button className="xp-btn" onClick={() => saveTasks(readTasks().map((t) => (t.id === task.id ? { ...t, done: t.done ? undefined : Date.now() } : t))) || setNote(FULL)}><CheckCheck size={20} aria-hidden />{task.done ? 'Wieder offen' : 'Erledigt'}</button>
        <Sure name="Löschen" icon={<Trash2 size={20} aria-hidden />} ask="Die Hausaufgabe, ihre Fotos und die Lösung werden gelöscht. Abgelegte PDFs bleiben." yes="Ja, löschen" onYes={remove} />
      </div>
    </Frame>
  );
}

function Working({ onStop }: { onStop: () => void }) {
  const steps = useSteps();
  return (
    <div className="xp-ask" role="status">
      <ul className="xh-steps">{steps.map((s, i) => <li key={i} data-is={s.is}>{s.text}{s.is === 'now' ? ' …' : ''}</li>)}</ul>
      <p className="xp-small">Das dauert manchmal eine Minute. Du kannst die Seite schließen, ich mache weiter.</p>
      <div><button className="xp-btn" onClick={onStop}><X size={20} aria-hidden />Abbrechen</button></div>
    </div>
  );
}

function Solution({ task, text: first, saved, busy, blocked, ai, talk, onHand, onNote }: { task: Task; text: string; saved?: string; busy: boolean; blocked: boolean; ai: Ctx['ai']; talk: PageProps['talk']; onHand: () => void; onNote: (n: string) => void }) {
  const [text, setText] = useState(first);
  const [changing, setChanging] = useState(false);
  const [wish, setWish] = useState('');
  const [hearing, setHearing] = useState(false);
  const newest = useRef(first);
  newest.current = text;
  const stored = useRef(first);
  const keep = () => {
    if (stored.current === newest.current || !readTasks().some((t) => t.id === task.id)) return;
    if (setWork(task.id, { solution: newest.current })) stored.current = newest.current;
    else onNote(FULL);
  };
  // What you type is kept a moment later, and at the latest when you go.
  useEffect(() => {
    const t = setTimeout(keep, 800);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => () => (keep(), hearWish(null)), []);
  const redo = (how?: string) => {
    keep();
    setChanging(false);
    setHearing(false);
    hearWish(null);
    void solveIt(task.id, ai, how);
  };
  const listen = () => {
    hearWish((said) => redo(said));
    setHearing(true);
    talk.tap();
  };
  const title = `${task.subject}, ${shortOf(task.text)}`;
  return (
    <>
      <h3>Lösung</h3>
      <textarea className="xh-solution" value={text} disabled={busy} onChange={(e) => setText(e.target.value)} aria-label="Lösung" rows={Math.min(18, Math.max(6, text.split('\n').length + 1))} />
      <div className="xp-line">
        <button className="xp-btn" disabled={busy || blocked} aria-expanded={changing} onClick={() => setChanging(!changing)}><Wand2 size={20} aria-hidden />Etwas ändern</button>
        <button className="xp-btn" disabled={busy || blocked} onClick={() => redo()}><RotateCcw size={20} aria-hidden />Neu lösen</button>
      </div>
      {changing && (
        <form className="xp-line" onSubmit={(e) => (e.preventDefault(), wish.trim() && redo(wish.trim()))}>
          <input value={wish} onChange={(e) => setWish(e.target.value)} placeholder="kürzer, nur Nummer 3 …" aria-label="Was soll anders sein?" maxLength={300} enterKeyHint="send" autoFocus />
          <button className="xp-btn go" disabled={!wish.trim()}>Ändern</button>
          <button type="button" className="xp-btn" onClick={listen}><Mic size={20} aria-hidden />{hearing && talk.phase === 'listening' ? talk.heard || 'Ich höre …' : 'Sagen'}</button>
        </form>
      )}
      <p className="xp-small">Vergleiche sie mit deiner eigenen. Auch eine KI verrechnet sich.</p>
      <PaperOut subject={task.subject ?? ''} title={title} text={text} kind="Lösung" day={task.due ?? ''} about={task.text} busy={busy} onHand={onHand}
        onSaved={(where) => setWork(task.id, { saved: where })} />
      {saved && <p className="xp-small xh-where">Zuletzt abgelegt: {saved}</p>}
    </>
  );
}
const CSS = `
.xh-row{display:flex;align-items:stretch}
.xh-row>label{flex:none;display:grid;place-items:center;width:60px}
.xh-row>button{flex:1;min-width:0;display:flex;align-items:center;gap:10px;min-height:76px;padding:12px 14px 12px 0;border:0;background:none;text-align:left}
.xh-row span{flex:1;min-width:0;overflow-wrap:anywhere}
.xh-row b{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;font-weight:500;font-size:17px}
.xh-row small{display:block;color:var(--m);font-size:14px;font-weight:400}
.xp .xh-line{display:flex;flex-wrap:wrap;gap:10px}.xh-line>*{flex:1 1 180px}
.xp-ask label{display:flex;flex-direction:column;gap:8px;color:var(--m);font-size:15px}
.xh-task p:first-child{font-size:20px;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}
.xp b{font-weight:600}
.xh-said{padding:14px 18px;border:1px solid var(--e);border-radius:20px;background:var(--c)}
.xh-steps li{padding:3px 0;color:var(--m)}.xh-steps li[data-is=now]{color:var(--t)}.xh-steps li[data-is=failed]{color:#ffb4a0}
.xh-solution{resize:vertical;user-select:text;-webkit-user-select:text}
.xh-where{overflow-wrap:anywhere}
.xh-end{padding-top:18px;border-top:1px solid var(--e)}
`;
