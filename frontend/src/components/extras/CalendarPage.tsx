/** Your calendar: day, week and month. Own entries can be changed here; the Android calendar and school are only shown. */
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { CheckSquare, ChevronLeft, ChevronRight, Plus, Square, Trash2 } from 'lucide-react';
import { agenda, changeEntry, daysBetween, items, parse, removeEntry, type Entry, type Item, type Repeat, type Scope } from '../../lib/extras/agenda';
import { KEPT } from '../../lib/extras/keep';
import { readTasks, saveTasks, stamp } from '../../lib/extras/tasks';
import { day0, DAYS, MONTHS } from '../../lib/extras/when';
import type { PageProps } from './ExtraPage';
import { Frame } from './Frame';
import { MayNotify } from './MayNotify';

type View = 'day' | 'week' | 'month';
const HOUR = 72; // px in the time grid: a lesson of 40 minutes is still 48 px high
const WIDE = '(min-width: 700px)';
const two = (n: number) => String(n).padStart(2, '0');
const clock = (ms: number) => `${new Date(ms).getHours()}:${two(new Date(ms).getMinutes())}`;
const monday = (d: Date) => day0(d, -((d.getDay() + 6) % 7));
const long = (d: Date) => `${DAYS[d.getDay()]}, ${d.getDate()}. ${MONTHS[d.getMonth()]}`;
const short = (d: Date) => DAYS[d.getDay()].slice(0, 2);
const FULL = 'Das konnte ich nicht speichern, der Speicher ist voll.';

export function range(view: View, at: Date): [Date, Date] {
  if (view === 'day') return [day0(at), day0(at, 1)];
  if (view === 'week') return [monday(at), day0(monday(at), 7)];
  const first = new Date(at.getFullYear(), at.getMonth(), 1);
  const from = monday(first);
  const weeks = Math.ceil((daysBetween(from, new Date(at.getFullYear(), at.getMonth() + 1, 1))) / 7);
  return [from, day0(from, 7 * weeks)];
}
function title(view: View, at: Date): string {
  if (view === 'day') return `${long(at)} ${at.getFullYear()}`;
  if (view === 'month') return `${MONTHS[at.getMonth()]} ${at.getFullYear()}`;
  const [a, b] = [monday(at), day0(monday(at), 6)];
  return `${a.getDate()}.${a.getMonth() === b.getMonth() ? '' : ` ${MONTHS[a.getMonth()]}`} bis ${b.getDate()}. ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
}
const step = (view: View, at: Date, by: number) => (view === 'month' ? new Date(at.getFullYear(), at.getMonth() + by, 1) : day0(at, by * (view === 'week' ? 7 : 1)));
const on = (list: Item[], d: Date) => list.filter((x) => x.start < day0(d, 1).getTime() && x.end > d.getTime());

/** Side by side where they overlap. top and height in px from the first hour. */
export function lanes(list: Item[], day: Date, first: number) {
  const zero = new Date(day.getFullYear(), day.getMonth(), day.getDate(), first).getTime();
  const end = day0(day, 1).getTime();
  const boxes = list.filter((x) => !x.allDay).map((x) => {
    const top = Math.max(0, ((x.start - zero) / 3_600_000) * HOUR);
    return { x, top, height: Math.max(48, ((Math.min(x.end, end) - zero) / 3_600_000) * HOUR - top), lane: 0, of: 1 };
  }).sort((a, b) => a.top - b.top || b.height - a.height);
  let group: typeof boxes = [], bottom = 0;
  const close = () => {
    const of = Math.max(0, ...group.map((b) => b.lane)) + 1;
    for (const b of group) b.of = of;
    group = [];
  };
  for (const b of boxes) {
    if (b.top >= bottom) close();
    let lane = 0;
    while (group.some((g) => g.lane === lane && g.top + g.height > b.top)) lane++;
    b.lane = lane;
    group.push(b);
    bottom = Math.max(bottom, b.top + b.height);
  }
  close();
  return boxes;
}

// ------------------------------------------------------------------- the form
type Form = { id?: string; day: string; title: string; allDay: boolean; date: string; from: string; to: string; lastDate: string; place: string; repeat: string; until: string; warn: number[] };
const REPEATS: [string, string][] = [['', 'Nie'], ['day1', 'Täglich'], ['week1', 'Wöchentlich'], ['week2', 'Alle 2 Wochen'], ['month1', 'Monatlich'], ['year1', 'Jährlich']];
const WARNS: [number, string][] = [[0, 'Zur Zeit'], [10, '10 Minuten vorher'], [30, '30 Minuten vorher'], [60, '1 Stunde vorher'], [1440, '1 Tag vorher']];
const often = (r?: Repeat) => (r ? `${r.every}${r.step}` : '');

export function blank(date: Date, hour?: number): Form {
  const h = hour ?? Math.min(22, new Date().getHours() + 1);
  const d = stamp(date, false);
  return { day: d, title: '', allDay: false, date: d, from: `${two(h)}:00`, to: `${two(h + 1)}:00`, lastDate: d, place: '', repeat: '', until: '', warn: [30] };
}
/** The entry's occurrence on that day, ready to be edited. */
export function formOf(e: Entry, day: string): Form {
  const start = parse(e.start)!, end = parse(e.end);
  const allDay = !e.start.includes('T');
  const span = end ? daysBetween(start, end) : 0;
  const date = e.repeat ? day : e.start.slice(0, 10);
  return {
    id: e.id, day, title: e.title, allDay, date,
    from: allDay ? '09:00' : e.start.slice(11), to: allDay ? '10:00' : end ? e.end!.slice(11) : stamp(new Date(start.getTime() + 3_600_000), true).slice(11),
    lastDate: stamp(day0(parse(date)!, span), false), place: e.place ?? '', repeat: often(e.repeat), until: e.repeat?.until ?? '', warn: e.warn ?? [],
  };
}
/** What to keep, or what is wrong with the form. */
export function entryOf(f: Form, old?: Entry): Omit<Entry, 'id'> | string {
  const title = f.title.trim().slice(0, 100);
  const date = parse(f.date);
  if (!title) return 'Gib dem Termin einen Namen.';
  if (!date) return 'Wähle ein Datum.';
  let start = f.date, end: string | undefined;
  if (f.allDay) {
    if (f.lastDate > f.date && parse(f.lastDate)) end = f.lastDate;
  } else {
    start = `${f.date}T${f.from}`;
    if (!parse(start)) return 'Wähle eine Uhrzeit.';
    // A stretch of several days stays one; otherwise "bis" before "von" is the next day.
    const span = old?.end ? daysBetween(parse(old.start)!, parse(old.end)!) : 0;
    const to = f.to && parse(`${f.date}T${f.to}`) ? f.to : '';
    if (to) end = `${stamp(day0(date, span > 1 ? span : to <= f.from ? 1 : 0), false)}T${to}`;
  }
  const kind = f.repeat.match(/^([a-z]+)(\d+)$/);
  if (kind && f.until && f.until < f.date) return '„Wiederholen bis“ liegt vor dem Termin.';
  const repeat = kind ? { every: kind[1] as Repeat['every'], step: Number(kind[2]), ...(f.until && { until: f.until }) } : undefined;
  return { title, start, end, place: f.place.trim() || undefined, repeat, skip: repeat ? old?.skip : undefined, warn: f.warn.length ? [...f.warn].sort((a, b) => a - b) : undefined, subject: old?.subject };
}

function Editor({ first, onDone }: { first: Form; onDone: (note: string) => void }) {
  const [f, setF] = useState(first);
  const [ask, setAsk] = useState<'' | 'save' | 'delete'>('');
  const [note, setNote] = useState('');
  const old = f.id ? agenda.read().find((e) => e.id === f.id) : undefined;
  const series = !!old?.repeat;
  const set = (p: Partial<Form>) => (setF({ ...f, ...p }), setAsk(''), setNote(''));
  const save = (scope: Scope) => {
    const next = entryOf(f, old);
    if (typeof next === 'string') return setNote(next);
    const kept = old ? changeEntry(old.id, f.day, next, scope) : agenda.save([...agenda.read(), { ...next, id: crypto.randomUUID() }]);
    return kept ? onDone('Gespeichert.') : setNote(FULL);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next = entryOf(f, old);
    if (typeof next === 'string') return setNote(next);
    return series ? setAsk('save') : save('all');
  };
  const remove = (scope: Scope) => (removeEntry(f.id!, f.day, scope) ? onDone('Gelöscht.') : setNote(FULL));
  const field = (label: string, input: ReactNode) => <label className="xc-field"><span>{label}</span>{input}</label>;
  const options = REPEATS.some(([v]) => v === f.repeat) ? REPEATS : [...REPEATS, [f.repeat, 'Wie bisher'] as [string, string]];
  const warns = [...WARNS, ...f.warn.filter((w) => !WARNS.some(([v]) => v === w)).map((w) => [w, `${w} Minuten vorher`] as [number, string])];
  return (
    <form className="xc-form" onSubmit={submit}>
      <h3>{f.id ? 'Termin ändern' : 'Neuer Termin'}</h3>
      {field('Titel', <input value={f.title} onChange={(e) => set({ title: e.target.value })} maxLength={100} autoFocus={!f.id} enterKeyHint="done" />)}
      <label className="xp-card xp-row"><span>Ganztägig</span><input type="checkbox" checked={f.allDay} onChange={(e) => set({ allDay: e.target.checked })} /></label>
      <div className="xc-two">
        {field(f.allDay ? 'Von Tag' : 'Datum', <input type="date" value={f.date} onChange={(e) => set({ date: e.target.value, ...(f.lastDate <= f.date || f.lastDate < e.target.value ? { lastDate: e.target.value } : {}) })} />)}
        {f.allDay && field('Bis Tag', <input type="date" value={f.lastDate} min={f.date} onChange={(e) => set({ lastDate: e.target.value })} />)}
      </div>
      {!f.allDay && (
        <div className="xc-two">
          {field('Von', <input type="time" value={f.from} onChange={(e) => set({ from: e.target.value })} />)}
          {field('Bis', <input type="time" value={f.to} onChange={(e) => set({ to: e.target.value })} />)}
        </div>
      )}
      {field('Ort', <input value={f.place} onChange={(e) => set({ place: e.target.value })} maxLength={100} />)}
      <div className="xc-two">
        {field('Wiederholen', <select value={f.repeat} onChange={(e) => set({ repeat: e.target.value })}>{options.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>)}
        {f.repeat && field('Wiederholen bis (leer: immer)', <input type="date" value={f.until} min={f.date} onChange={(e) => set({ until: e.target.value })} />)}
      </div>
      <fieldset className="xc-warn">
        <legend>Erinnern</legend>
        {warns.map(([v, name]) => (
          <label key={v}><input type="checkbox" checked={f.warn.includes(v)} onChange={() => set({ warn: f.warn.includes(v) ? f.warn.filter((w) => w !== v) : [...f.warn, v] })} />{name}</label>
        ))}
        {!f.warn.length && <p className="xp-small">Keine Erinnerung.</p>}
      </fieldset>
      {note && <p role="alert">{note}</p>}
      {ask ? (
        <div className="xp-ask" role="alertdialog" aria-label={ask === 'save' ? 'Speichern' : 'Löschen'}>
          <p>{!series ? 'Diesen Termin wirklich löschen?' : ask === 'save' ? 'Der Termin wiederholt sich. Was soll ich ändern?' : 'Der Termin wiederholt sich. Was soll ich löschen?'}</p>
          <div>
            {!series ? <button type="button" className="xp-btn go" onClick={() => remove('all')}>Ja, löschen</button> : (
              <>
                {(ask === 'delete' || f.repeat === often(old!.repeat)) && <button type="button" className="xp-btn go" onClick={() => (ask === 'save' ? save('one') : remove('one'))}>Nur diesen</button>}
                <button type="button" className="xp-btn go" onClick={() => (ask === 'save' ? save('all') : remove('all'))}>Alle</button>
              </>
            )}
            <button type="button" className="xp-btn" autoFocus onClick={() => setAsk('')}>Abbrechen</button>
          </div>
        </div>
      ) : (
        <div className="xp-line">
          <button className="xp-btn go">Speichern</button>
          <button type="button" className="xp-btn" onClick={() => onDone('')}>Abbrechen</button>
          {f.id && <button type="button" className="xp-btn xp-bad" onClick={() => setAsk('delete')}><Trash2 size={20} aria-hidden />Löschen</button>}
        </div>
      )}
    </form>
  );
}

// ------------------------------------------------------------------- the page
const KINDS = { entry: 'Termin', device: 'Android-Kalender', lesson: 'Stunde', exam: 'Klausur', task: 'Aufgabe' };
const when = (x: Item) => (x.allDay ? 'ganztägig' : x.kind === 'task' ? clock(x.start) : `${clock(x.start)} bis ${clock(x.end)}`);
const spoken = (x: Item) => [KINDS[x.kind], x.title, when(x), x.place, x.note, x.off && 'fällt aus'].filter(Boolean).join(', ');
const Box = ({ done }: { done?: boolean }) => (done ? <CheckSquare size={18} aria-hidden /> : <Square size={18} aria-hidden />);
const cls = (x: Item) => `xc-item xc-${x.kind}${x.off ? ' off' : ''}${x.done ? ' done' : ''}`;

export default function CalendarPage({ arg, onClose }: PageProps) {
  const [view, setView] = useState<View>(() => (parse(arg) ? 'day' : 'week'));
  const [at, setAt] = useState(() => day0(parse(arg) ?? new Date()));
  const [list, setList] = useState<Item[]>([]);
  const [edit, setEdit] = useState<Form | null>(null);
  const [note, setNote] = useState('');
  const [fresh, setFresh] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const [wide, setWide] = useState(() => window.matchMedia?.(WIDE).matches ?? true);

  useEffect(() => {
    const again = () => setFresh((n) => n + 1);
    window.addEventListener(KEPT, again);
    window.addEventListener('focus', again);
    const media = window.matchMedia?.(WIDE);
    const size = () => setWide(media.matches);
    media?.addEventListener('change', size);
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => (window.removeEventListener(KEPT, again), window.removeEventListener('focus', again), media?.removeEventListener('change', size), clearInterval(timer));
  }, []);
  useEffect(() => {
    let dead = false;
    void items(...range(view, at), { done: true }).then((l) => !dead && setList(l));
    return () => void (dead = true);
  }, [view, at, fresh]);

  const go = (v: View, d = at) => (setView(v), setAt(d), setNote(''));
  const add = (d: Date, hour?: number) => (setNote(''), setEdit(blank(d, hour)));
  const open = (x: Item) => {
    setNote('');
    if (x.kind === 'task') return void (saveTasks(readTasks().map((t) => (t.id === x.id ? { ...t, done: t.done ? undefined : Date.now() } : t))) || setNote(FULL));
    if (x.kind === 'entry') {
      const e = agenda.read().find((e) => e.id === x.id);
      return e && setEdit(formOf(e, x.day));
    }
    setNote(`${spoken(x)}.${x.kind === 'device' ? ' Ändern kannst du ihn nur in deiner Kalender-App.' : ''}`);
  };

  const row = (x: Item, d: Date) => {
    const time = x.allDay ? 'ganztägig' : x.start < d.getTime() ? `bis ${clock(x.end)}` : clock(x.start);
    const body = (
      <>
        <time>{time}</time>
        <span><b>{x.title}</b><small>{[x.kind !== 'entry' && KINDS[x.kind], !x.allDay && x.kind !== 'task' && `bis ${clock(x.end)}`, x.place, x.note].filter(Boolean).join(', ')}</small>{x.off && <strong>fällt aus</strong>}</span>
      </>
    );
    return (
      <li key={`${x.kind}${x.id}${x.start}`}>
        {x.kind === 'task'
          ? <label className={cls(x)}><input type="checkbox" checked={!!x.done} onChange={() => open(x)} />{body}</label>
          : <button className={cls(x)} onClick={() => open(x)} aria-label={spoken(x)}>{body}</button>}
      </li>
    );
  };

  const chip = (x: Item, style?: React.CSSProperties) => (
    <button key={`${x.kind}${x.id}${x.start}`} className={cls(x)} style={style} onClick={() => open(x)} aria-label={spoken(x)} {...(x.kind === 'task' && { role: 'checkbox', 'aria-checked': !!x.done })}>
      <b>{x.kind === 'task' && <Box done={x.done} />}{x.title}</b>
      {x.off ? <strong>fällt aus</strong> : <small>{[!x.allDay && clock(x.start), x.kind === 'exam' ? x.note : x.place].filter(Boolean).join(', ')}</small>}
    </button>
  );

  const grid = (days: Date[]) => {
    const perDay = days.map((d) => on(list, d));
    const timed = perDay.flatMap((l, i) => l.filter((x) => !x.allDay).map((x) => [x, days[i]] as const));
    const first = Math.min(7, ...timed.map(([x, d]) => (x.start < d.getTime() ? 0 : new Date(x.start).getHours())));
    const last = Math.max(20, ...timed.map(([x, d]) => (x.end >= day0(d, 1).getTime() ? 24 : Math.ceil(new Date(x.end).getHours() + new Date(x.end).getMinutes() / 60))));
    const hours = Array.from({ length: last - first }, (_, i) => first + i);
    const line = ((now.getHours() + now.getMinutes() / 60 - first) * HOUR);
    const cols = { gridTemplateColumns: `44px repeat(${days.length}, minmax(0, 1fr))` };
    return (
      <div className="xc-grid">
        <div className="xc-head" style={cols}>
          <span />
          {days.map((d) => (
            <button key={d.getTime()} className={daysBetween(d, now) ? '' : 'today'} onClick={() => go('day', d)} aria-label={`${long(d)}${daysBetween(d, now) ? '' : ', heute'}`}>
              {short(d)} <b>{d.getDate()}</b>
            </button>
          ))}
          {perDay.some((l) => l.some((x) => x.allDay)) && (
            <>
              <span className="xc-hour">ganz&shy;tägig</span>
              {perDay.map((l, i) => <div key={i} className="xc-all">{l.filter((x) => x.allDay).map((x) => chip(x))}</div>)}
            </>
          )}
        </div>
        <div className="xc-times" style={cols}>
          <div aria-hidden>{hours.map((h) => <div key={h} className="xc-hour" style={{ height: HOUR }}>{h}:00</div>)}</div>
          {days.map((d, i) => (
            <div key={d.getTime()} className="xc-col" style={{ height: hours.length * HOUR }}>
              {hours.map((h) => <button key={h} className="xc-free" style={{ top: (h - first) * HOUR, height: HOUR }} onClick={() => add(d, Math.min(22, h))} aria-label={`Neuer Termin am ${long(d)} um ${h} Uhr`} />)}
              {lanes(perDay[i], d, first).map((b) => chip(b.x, { position: 'absolute', top: b.top, height: b.height - 2, left: `${(100 * b.lane) / b.of}%`, width: `calc(${100 / b.of}% - 2px)` }))}
              {!daysBetween(d, now) && line >= 0 && line <= hours.length * HOUR && <div className="xc-now" style={{ top: line }} role="img" aria-label={`Jetzt ist es ${clock(now.getTime())}`} />}
            </div>
          ))}
        </div>
      </div>
    );
  };

  const [from, to] = range(view, at);
  const days = Array.from({ length: daysBetween(from, to) }, (_, i) => day0(from, i));
  return (
    <Frame title="Kalender" own onClose={onClose}>
      <MayNotify />
      <style>{CSS}</style>
      {edit ? <Editor first={edit} onDone={(n) => (setEdit(null), setNote(n), setFresh((x) => x + 1))} /> : (
        <div className="xc">
          <div className="xc-bar">
            <div className="xc-tabs" role="group" aria-label="Ansicht">
              {([['day', 'Tag'], ['week', 'Woche'], ['month', 'Monat']] as const).map(([v, n]) => <button key={v} aria-pressed={view === v} onClick={() => go(v)}>{n}</button>)}
            </div>
            <div className="xc-move">
              <button className="xp-ico" onClick={() => go(view, step(view, at, -1))} aria-label="Zurückblättern"><ChevronLeft size={24} /></button>
              <button className="xp-btn" onClick={() => go(view, day0(new Date()))}>Heute</button>
              <button className="xp-ico" onClick={() => go(view, step(view, at, 1))} aria-label="Weiterblättern"><ChevronRight size={24} /></button>
            </div>
            <button className="xp-btn go" onClick={() => add(view === 'day' ? at : now >= from && now < to ? day0(now) : at)}><Plus size={20} aria-hidden />Termin</button>
          </div>
          <h3 aria-live="polite">{title(view, at)}</h3>
          {note && <p role="status">{note}</p>}
          {view === 'month' ? (
            <div className="xc-month">
              {days.slice(0, 7).map((d) => <span key={d.getDay()} aria-hidden>{short(d)}</span>)}
              {days.map((d) => {
                const l = on(list, d).filter((x) => x.kind !== 'lesson');
                return (
                  <button key={d.getTime()} className={`${d.getMonth() === at.getMonth() ? '' : 'other'}${daysBetween(d, now) ? '' : ' today'}`} onClick={() => go('day', d)}
                    aria-label={`${long(d)}, ${l.length === 1 ? 'ein Eintrag' : l.length ? `${l.length} Einträge` : 'nichts'}${daysBetween(d, now) ? '' : ', heute'}`}>
                    <b>{d.getDate()}</b>
                    {wide ? l.slice(0, 2).map((x) => <span key={`${x.id}${x.start}`} className={cls(x)}>{x.title}</span>) : null}
                    {wide ? l.length > 2 && <small>+{l.length - 2}</small> : l.length > 0 && <small><i aria-hidden>{'•'.repeat(Math.min(3, l.length))}</i>{l.length > 3 ? l.length : ''}</small>}
                  </button>
                );
              })}
            </div>
          ) : view === 'week' && !wide ? (
            days.map((d) => (
              <section key={d.getTime()} aria-label={long(d)}>
                <div className="xc-dayhead">
                  <button onClick={() => go('day', d)} className={daysBetween(d, now) ? '' : 'today'}>{long(d)}{daysBetween(d, now) ? '' : ' (heute)'}</button>
                  <button className="xp-ico" onClick={() => add(d)} aria-label={`Neuer Termin am ${long(d)}`}><Plus size={20} /></button>
                </div>
                {on(list, d).length > 0 && <ul className="xp-card">{on(list, d).map((x) => row(x, d))}</ul>}
              </section>
            ))
          ) : grid(days)}
        </div>
      )}
    </Frame>
  );
}

const CSS = `
.xp-body>.xc{max-width:1200px;display:flex;flex-direction:column;gap:14px}
.xc-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}.xc-move{display:flex;align-items:center;gap:4px}
.xc-tabs{display:flex;border:1px solid var(--e);border-radius:26px;overflow:hidden}.xc-tabs button{min-height:50px;padding:0 18px;border:0;background:none}.xc-tabs button[aria-pressed=true]{background:color-mix(in srgb,var(--a) 32%,transparent)}
.xc button.xc-item,.xc label.xc-item{text-align:left;font-weight:400}
.xc .xc-item{min-width:0;border:1px solid color-mix(in srgb,var(--a) 55%,transparent);background:color-mix(in srgb,var(--a) 20%,#0d0404);color:var(--t)}
.xc .xc-item.xc-lesson{border-color:var(--e);background:#22191c}.xc .xc-item.xc-device{border-color:#6b7f99;background:#141b26}.xc .xc-item.xc-task{border-color:#8a7a3a;background:#211c0a}.xc .xc-item.xc-exam{border:2px solid #ffb4a0}
.xc .xc-item.off b,.xc .xc-item.done b{text-decoration:line-through}.xc .xc-item.off b,.xc .xc-item.done{color:var(--m)}.xc .xc-item strong{display:block;font-size:14px;color:#ffb4a0}
.xc ul .xc-item{display:flex;align-items:center;gap:14px;width:100%;min-height:60px;padding:8px 14px;border-width:0 0 0 5px;border-radius:0;cursor:pointer}
.xc ul time{flex:0 0 4.6em;font-size:15px;color:var(--m);font-variant-numeric:tabular-nums}.xc ul span{flex:1;min-width:0;overflow-wrap:anywhere}.xc ul b{font-weight:500}.xc ul small{display:block;font-size:14px;color:var(--m)}
.xc-dayhead{display:flex;align-items:center;justify-content:space-between;margin-bottom:4px}.xc-dayhead>button:first-child{flex:1;min-height:48px;padding:0 4px;border:0;background:none;text-align:left}.xc .today{color:var(--a)!important}
.xc-grid{border:1px solid var(--e);border-radius:16px}
.xc-head,.xc-times{display:grid}
.xc-head{position:sticky;top:-6px;z-index:3;background:#0d0404;border-bottom:1px solid var(--e);border-radius:16px 16px 0 0}
.xc-head>button{min-height:48px;padding:0 2px;border:0;border-left:1px solid var(--e);background:none;font-weight:400}.xc-head>button.today{background:color-mix(in srgb,var(--a) 16%,transparent)}
.xc-hour{padding:2px 4px 0 0;font-size:14px;line-height:1.2;text-align:right;color:var(--m);overflow:hidden}
.xc-all{display:flex;flex-direction:column;gap:2px;min-width:0;padding:2px 0;border-left:1px solid var(--e);border-top:1px solid var(--e)}.xc-all>.xc-item{min-height:48px}
.xc-col{position:relative;min-width:0;border-left:1px solid var(--e)}
.xc .xc-free{position:absolute;left:0;width:100%;padding:0;border:0;border-bottom:1px solid var(--e);border-radius:0;background:none}
.xc-col>.xc-item,.xc-all>.xc-item{display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start;overflow:hidden;padding:3px 4px;border-radius:8px;line-height:1.25;overflow-wrap:anywhere;hyphens:auto}
.xc-col>.xc-item{z-index:1}.xc-item>b{flex:none;font:500 14px/1.25 "Geist Variable",sans-serif}.xc-item>b>svg{display:inline;vertical-align:-4px;margin-right:4px}.xc-item>small{font-size:14px;color:var(--m)}
.xc-now{position:absolute;left:0;right:0;z-index:2;height:2px;margin-top:-1px;background:var(--a);pointer-events:none}.xc-now::before{content:"";position:absolute;left:-4px;top:-4px;width:10px;height:10px;border-radius:50%;background:var(--a)}
.xc-month{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px}.xc-month>span{font-size:14px;color:var(--m);text-align:center}
.xc-month>button{display:flex;flex-direction:column;align-items:stretch;gap:2px;min-width:0;min-height:64px;padding:4px;border:1px solid var(--e);border-radius:10px;background:var(--c);font-weight:400;text-align:center}
.xc-month>button.other{opacity:.5}.xc-month>button.today{border:2px solid var(--a)}.xc-month small{font-size:14px;color:var(--m)}.xc-month i{font-style:normal;color:var(--a);letter-spacing:2px;margin-right:2px}
.xc-month span.xc-item{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 4px;border-radius:5px;font-size:14px;text-align:left}
@media (min-width:700px){.xc-month>button{min-height:84px}}
.xp-body>.xc-form{display:flex;flex-direction:column;gap:14px}.xc-field{display:flex;flex-direction:column;gap:4px;min-width:0;font-size:15px;color:var(--m)}.xc-field>:is(input,select){width:100%}
.xc-two{display:flex;flex-wrap:wrap;gap:10px}.xc-two>*{flex:1 1 150px}
.xc-warn{display:flex;flex-wrap:wrap;gap:4px 18px;margin:0;padding:8px 14px;border:1px solid var(--e);border-radius:16px}.xc-warn label{display:flex;align-items:center;gap:10px;min-height:48px}
`;
