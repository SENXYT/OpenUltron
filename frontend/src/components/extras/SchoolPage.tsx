/** Timetable, homework and exams from WebUntis, and signing in there. The school's words are only ever shown as text. */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BellRing, ChevronLeft, ChevronRight, LogOut, RefreshCw, ScanLine, Search } from 'lucide-react';
import { KEPT } from '../../lib/extras/keep';
import { sayDue, stamp } from '../../lib/extras/tasks';
import { day0, sayWhen } from '../../lib/extras/when';
import { begins, comingExams, dateOf, dayEnds, ends, fullName, lessonsOn, merged, openHomework, takesPlace, title } from '../../lib/school/plan';
import { school, type Lesson, type School } from '../../lib/school/school';
import { allowNotes, searchSchools, setEvery, signIn, signInCode, signOut, syncNow, untisState, type Found, type Untis } from '../../lib/school/untis';
import { QrScanner } from '../PhoneLink';
import type { PageProps } from './ExtraPage';
import { Frame, Sure } from './Frame';

const KIND: Record<Lesson['kind'], string> = { normal: '', cancelled: 'Fällt aus', substitute: 'Vertretung', changed: 'Geändert' };
const clock = (time: string) => time.replace(/^0/, '');
const up = (s: string) => s.charAt(0).toLocaleUpperCase('de') + s.slice(1);
const names = ['Heute', 'Morgen', 'Übermorgen'];

/** The day to start with: the one asked for, today, or the next one with school when today is over. */
export function firstDay(asked: string, s: School | null, now = new Date()): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(asked)) return asked;
  const today = stamp(now, false);
  const last = s && dayEnds(now, s.lessons);
  if (!s || (last && dateOf(today, last) > now)) return today;
  return s.lessons.map((l) => l.date).sort().find((d) => d > today) ?? today;
}

/** One day with its lessons, and the way to the day before and after. */
export function DayCard({ s, date, now, onDay }: { s: School; date: string; now: Date; onDay: (date: string) => void }) {
  const day = dateOf(date);
  const list = merged(lessonsOn(day, s.lessons));
  const days = [...new Set([...s.lessons.map((l) => l.date), stamp(now, false)])].sort();
  const before = days.filter((d) => d < date).pop();
  const after = days.find((d) => d > date);
  const near = names[[0, 1, 2].findIndex((n) => stamp(day0(now, n), false) === date)];
  return (
    <section aria-label="Stundenplan">
      <div className="xs-day">
        <button className="xp-ico" disabled={!before} onClick={() => onDay(before!)} aria-label="Tag davor"><ChevronLeft size={24} /></button>
        <h3 aria-live="polite">{near && <b>{near}</b>}{day.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
        <button className="xp-ico" disabled={!after} onClick={() => onDay(after!)} aria-label="Tag danach"><ChevronRight size={24} /></button>
      </div>
      {list.length ? (
        <ul className="xp-card">
          {list.map((l) => {
            const on = takesPlace(l);
            const running = on && begins(l) <= now && ends(l) > now;
            return (
              <li key={`${l.from}${l.to}${l.subject}${l.room}${l.kind}`} className={`xp-row${running ? ' xs-now' : ''}${on ? '' : ' xs-off'}`} aria-current={running ? 'time' : undefined}>
                <time>{clock(l.from)}<small>{clock(l.to)}</small></time>
                <span>
                  {on ? title(l) : <s>{title(l)}</s>}
                  <small>{[running && 'Jetzt', on && l.room && `Raum ${l.room}`, l.info].filter(Boolean).join(' · ')}</small>
                </span>
                {KIND[l.kind] && <b className="xs-kind">{KIND[l.kind]}</b>}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="xp-small xs-none">Keine Schule.</p>
      )}
    </section>
  );
}

function Work({ s, now, onOpen }: { s: School; now: Date; onOpen: (task: string) => void }) {
  const work = openHomework(now, s);
  const exams = comingExams(now, s);
  const hidden = (what: RegExp) => s.notes.some((n) => what.test(n));
  return (
    <>
      {(work.length > 0 || !hidden(/Hausaufgaben/)) && <h3>Hausaufgaben</h3>}
      {work.length > 0 ? (
        <ul className="xp-card" aria-label="Hausaufgaben">
          {work.map((h) => <li key={h.id}><button className="xs-pick" onClick={() => onOpen(`untis-${h.id}`)}><span>{h.text}<small>{[h.subject && fullName(h.subject, s.lessons), sayDue(h.due)].filter(Boolean).join(', ')}</small></span><ChevronRight size={20} aria-hidden /></button></li>)}
        </ul>
      ) : (
        !hidden(/Hausaufgaben/) && <p className="xp-small">Nichts offen.</p>
      )}
      {(exams.length > 0 || !hidden(/Klausuren/)) && <h3>Klausuren</h3>}
      {exams.length > 0 ? (
        <ul className="xp-card" aria-label="Klausuren">
          {exams.map((e) => <li key={e.id} className="xp-row"><span>{fullName(e.subject, s.lessons)}<small>{[up(sayWhen(dateOf(e.date, e.from), !e.from, now)), e.name, e.text].filter(Boolean).join(' · ')}</small></span></li>)}
        </ul>
      ) : (
        !hidden(/Klausuren/) && <p className="xp-small">Keine eingetragen.</p>
      )}
      {s.notes.map((n) => <p key={n} className="xp-small">{n}</p>)}
    </>
  );
}

/** First your school, then your name and password. The QR code of the Untis app is another way. */
export function SignIn({ last = '', busy, problem, onSearch, onSignIn, onCode, onScan }: {
  last?: string; // the school you had
  busy: string;
  problem: string;
  onSearch: (text: string) => Promise<Found[] | null>;
  onSignIn: (at: Found, user: string, password: string) => void;
  onCode: (code: string) => void;
  onScan: () => void;
}) {
  const [text, setText] = useState(last);
  const [found, setFound] = useState<Found[] | null>(null);
  const [at, setAt] = useState<Found | null>(null);
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const search = (e: FormEvent) => {
    e.preventDefault();
    setFound(null);
    if (text.trim()) void onSearch(text.trim()).then(setFound);
  };
  const enter = (e: FormEvent) => {
    e.preventDefault();
    if (!at || !user.trim() || !password) return;
    onSignIn(at, user.trim(), password);
    setPassword(''); // not kept here a moment longer than needed
  };
  const say = <p className="xp-small" role={problem ? 'alert' : 'status'}>{problem || busy}</p>;
  if (at)
    return (
      <form className="xs-in" onSubmit={enter}>
        <h3>{at.name}</h3>
        <p className="xp-small">Melde dich so an wie in der Untis-App.</p>
        <label>Benutzername<input name="username" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus maxLength={100} enterKeyHint="next" /></label>
        <label>Passwort<input name="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" maxLength={200} enterKeyHint="go" /></label>
        {say}
        <div className="xp-line">
          <button className="xp-btn go" disabled={!!busy || !user.trim() || !password}>Anmelden</button>
          <button type="button" className="xp-btn" disabled={!!busy} onClick={() => (setAt(null), setPassword(''))}>Andere Schule</button>
        </div>
        <p className="xp-small">Dein Passwort geht nur an WebUntis. Ultron merkt sich danach statt des Passworts einen Schlüssel, wenn deine Schule das kann, und zwar verschlüsselt auf diesem Gerät.</p>
      </form>
    );
  return (
    <>
      <form className="xs-in" onSubmit={search}>
        <h3>Bei WebUntis anmelden</h3>
        <p className="xp-small">Dann kennt Ultron deinen Stundenplan, deine Hausaufgaben und Klausuren und meldet sofort, wenn etwas ausfällt.</p>
        <div className="xp-line">
          <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Name oder Ort deiner Schule" aria-label="Name oder Ort deiner Schule" maxLength={100} enterKeyHint="search" />
          <button className="xp-btn go" disabled={!!busy || !text.trim()}><Search size={20} aria-hidden />Schule suchen</button>
        </div>
        {say}
      </form>
      {found && (found.length ? (
        <ul className="xp-card" aria-label="Gefundene Schulen">
          {found.map((f) => <li key={`${f.server}/${f.school}`}><button className="xs-pick" onClick={() => setAt(f)}><span>{f.name}<small>{f.ort}</small></span><ChevronRight size={20} aria-hidden /></button></li>)}
        </ul>
      ) : (
        <p className="xp-small" role="status">Keine Schule gefunden. Versuch es nur mit dem Ort oder einem Teil des Namens.</p>
      ))}
      <details className="xs-more">
        <summary>Mit QR-Code anmelden</summary>
        <p className="xp-small">Der Code steht in der Untis-App oder auf der WebUntis-Seite unter Profil, Freigaben, Anzeigen.</p>
        <button className="xp-btn" disabled={!!busy} onClick={onScan}><ScanLine size={20} aria-hidden />QR-Code scannen</button>
        <form className="xp-line" onSubmit={(e) => (e.preventDefault(), onCode(code.trim()), setCode(''))}>
          <input type="password" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Oder als Text" aria-label="Text des QR-Codes" autoComplete="off" maxLength={1000} />
          <button className="xp-btn" disabled={!!busy || !code.trim()}>Anmelden</button>
        </form>
      </details>
    </>
  );
}

const EVERY: [number, string][] = [[0, 'Aus'], [30, 'Alle 30 Minuten'], [60, 'Jede Stunde'], [180, 'Alle 3 Stunden']];

export function Account({ u, busy, problem, now, onSync, onEvery, onNotes, onSignOut }: { u: Untis; busy: string; problem: string; now: Date; onSync: () => void; onEvery: (minutes: number) => void; onNotes: () => void; onSignOut: () => void }) {
  return (
    <>
      <h3>WebUntis</h3>
      {!u.notes && u.minutes > 0 && (
        <div className="xp-ask">
          <p>Soll Ultron dir sofort sagen, wenn eine Stunde ausfällt oder sich ändert? Dafür braucht er Benachrichtigungen.</p>
          <div><button className="xp-btn go" onClick={onNotes}><BellRing size={20} aria-hidden />Benachrichtigungen erlauben</button></div>
        </div>
      )}
      <div className="xp-card">
        <div className="xp-row"><span>{u.school}<small>Angemeldet als {u.user}</small></span></div>
        <div className="xp-row">
          <span>{u.at ? `Zuletzt geholt ${sayWhen(new Date(u.at), false, now)}` : 'Noch nichts geholt'}{(problem || busy || u.error) && <small role={problem || (!busy && u.error) ? 'alert' : 'status'}>{problem || busy || u.error}</small>}</span>
          <button className="xp-btn" disabled={!!busy} onClick={onSync}><RefreshCw size={20} aria-hidden />Jetzt abgleichen</button>
        </div>
        <label className="xp-row xs-every">
          <span>Von selbst nachsehen<small>{u.minutes ? 'Vor und während der Schule alle 15 Minuten, abends stündlich' : 'Aus: Ausfälle werden nicht gemeldet'}</small></span>
          <select value={u.minutes} onChange={(e) => onEvery(Number(e.target.value))}>
            {!EVERY.some(([m]) => m === u.minutes) && <option value={u.minutes}>Alle {u.minutes} Minuten</option>}
            {EVERY.map(([m, name]) => <option key={m} value={m}>{name}</option>)}
          </select>
        </label>
      </div>
      {u.keeps === 'password' && <p className="xp-small">Deine Schule gibt keinen App-Schlüssel heraus. Darum liegt dein Passwort verschlüsselt auf diesem Gerät.</p>}
      <Sure name="Abmelden" icon={<LogOut size={20} aria-hidden />} ask="Ultron vergisst deine Anmeldung und den Stundenplan. Bei WebUntis selbst ändert sich nichts." yes="Ja, abmelden" onYes={onSignOut} />
    </>
  );
}

export default function SchoolPage({ onClose, arg, show }: PageProps) {
  const [s, setS] = useState(school);
  const [u, setU] = useState<Untis | null | undefined>(undefined); // null: not on the tablet
  const [day, setDay] = useState(() => firstDay(arg, school()));
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [scan, setScan] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const look = useCallback(() => void untisState().then(setU), []);
  useEffect(() => {
    const kept = () => (setS(school()), look());
    look();
    const id = setInterval(() => (setNow(new Date()), look()), 30_000);
    window.addEventListener(KEPT, kept);
    return () => (clearInterval(id), window.removeEventListener(KEPT, kept));
  }, [look]);

  const run = async <T,>(what: string, job: () => Promise<T>): Promise<T | null> => {
    setBusy(what);
    setProblem('');
    try {
      return await job();
    } catch (e) {
      setProblem((e as Error).message);
      return null;
    } finally {
      setBusy('');
      look();
    }
  };
  const enter = (job: () => Promise<Untis>) =>
    void run('Ich melde dich an …', job).then(async (got) => {
      if (!got) return;
      setU(got);
      if (await run('Ich hole deinen Stundenplan …', syncNow)) setDay(firstDay('', school()));
    });
  const out = !!u && (!u.signedIn || u.again);
  return (
    <>
      <Frame title="Schule" own onClose={onClose}>
        <style>{CSS}</style>
        {out && u.again && <p role="alert">{u.error}</p>}
        {out && <SignIn key={u.school} last={u.school} busy={busy} problem={problem} onSearch={(text) => run('Ich suche …', () => searchSchools(text))} onSignIn={(at, user, password) => enter(() => signIn(at, user, password))} onCode={(code) => enter(() => signInCode(code))} onScan={() => setScan(true)} />}
        {s && s.lessons.length > 0 && <DayCard s={s} date={day} now={now} onDay={setDay} />}
        {s && <Work s={s} now={now} onOpen={(task) => show('homework', task)} />}
        {u === null && <p className="xp-small">Bei WebUntis anmelden kannst du dich in der App auf dem Tablet oder Handy.</p>}
        {u && u.signedIn && <Account u={u} busy={busy} problem={out ? '' : problem} now={now} onSync={() => void run('Ich sehe nach …', syncNow)} onEvery={(m) => void run('', () => setEvery(m))} onSignOut={() => void run('', signOut)}
          onNotes={() => void run('', async () => {
            await allowNotes();
            if (!(await untisState())?.notes) throw new Error('Android hat Benachrichtigungen nicht erlaubt. Du kannst sie in den Android-Einstellungen unter Apps, Mein Ultron einschalten.');
          })} />}
      </Frame>
      {scan && (
        <QrScanner title="Scanne den Code aus Untis" label="QR-Code aus Untis scannen" wrong="Das ist kein Untis-Code. Er steht unter Profil, Freigaben, Anzeigen." stuck="Der Scanner ist nicht gestartet. Füge den Text des Codes ein." onExit={() => setScan(false)}
          onText={(text) => /^untis:\/\/setschool/i.test(text) && (setScan(false), enter(() => signInCode(text)), true)} />
      )}
    </>
  );
}

const CSS = `
.xs-day{display:flex;align-items:center;gap:6px;margin-bottom:10px}.xs-day h3{flex:1;min-width:0;text-align:center}.xs-day b{display:block;font-weight:400;font-size:14px;color:var(--m)}
.xs-day+.xs-none{text-align:center;padding:18px}
.xp-row time{flex:none;width:52px;text-align:right;font-variant-numeric:tabular-nums}.xs-off time,.xs-off s{opacity:.6}
.xs-now{box-shadow:inset 4px 0 var(--a);background:color-mix(in srgb,var(--a) 14%,transparent)}
.xs-kind{flex:none;margin-right:8px;padding:4px 10px;border:1px solid currentColor;border-radius:14px;font-weight:500;font-size:14px;color:#ffb4a0}
.xs-in{display:flex;flex-direction:column;gap:14px}.xs-in label{display:flex;flex-direction:column;gap:6px}
.xs-pick{display:flex;align-items:center;gap:12px;width:100%;min-height:60px;padding:8px 16px 8px 18px;border:0;background:none;text-align:left}.xs-pick span{flex:1;min-width:0;overflow-wrap:anywhere}.xs-pick small{display:block;color:var(--m);font-weight:400;font-size:14px}
.xs-more summary{line-height:48px;cursor:pointer}.xs-more>*+*{margin-top:12px!important}.xs-more>form>input{flex-basis:160px}
.xs-every{flex-wrap:wrap}.xs-every span{flex:1 1 220px}
@media (max-width:480px){.xp-row:has(.xp-btn){flex-wrap:wrap;padding:12px 18px}.xp-row:has(.xp-btn)>span{flex-basis:100%}}
`;
