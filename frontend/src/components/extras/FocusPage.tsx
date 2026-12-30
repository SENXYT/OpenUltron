/** Lernzeit: the clock while it runs, else what it shall be like. */
import { useEffect, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { APPS, distractions, focus, phase, phases, setDistractions, startFocus, stopFocus, studyShelf } from '../../lib/extras/focus';
import { plan } from '../../lib/extras/alerts';
import { KEPT } from '../../lib/extras/keep';
import { mayRemind } from '../../lib/extras/remind';
import { stamp } from '../../lib/extras/tasks';
import { day0 } from '../../lib/extras/when';
import { subjects } from '../../lib/school/plan';
import type { PageProps } from './ExtraPage';
import { Frame } from './Frame';
import { MayNotify } from './MayNotify';

const KINDS: [name: string, work: number, rest: number][] = [['25 und 5', 25, 5], ['45 und 10', 45, 10], ['50 und 10', 50, 10], ['15 und 5', 15, 5]];
const long = (m: number) => (m < 60 ? `${m} Min.` : `${Math.floor(m / 60)} Std.${m % 60 ? ` ${m % 60} Min.` : ''}`);
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

export default function FocusPage({ onClose }: PageProps) {
  const [now, setNow] = useState(Date.now);
  const [kind, setKind] = useState(0);
  const [rounds, setRounds] = useState(4);
  const [subject, setSubject] = useState('');
  const [apps, setApps] = useState(distractions);
  const [pilot, setPilot] = useState(true);
  const [note, setNote] = useState('');
  const f = focus(now);
  const p = f && phase(f, now);
  const running = !!f;
  useEffect(() => {
    const look = () => setNow(Date.now());
    const beat = running ? window.setInterval(look, 500) : 0;
    window.addEventListener(KEPT, look);
    return () => (clearInterval(beat), window.removeEventListener(KEPT, look));
  }, [running]);
  useEffect(() => void mayRemind().then((m) => setPilot(m.pilot)), []);
  const names = subjects().map((s) => s.name);
  const today = stamp(new Date(now), false);
  const since = stamp(day0(new Date(now), -((new Date(now).getDay() + 6) % 7)), false);
  const sum = (from: string) => studyShelf.read().filter((s) => s.day >= from && s.day <= today).reduce((a, s) => a + s.minutes, 0);
  const all = f ? phases(f) : [];
  return (
    <Frame title="Lernzeit" own onClose={onClose}>
      <MayNotify />
      {f && p ? (
        <section className="xf-run" aria-label="Lernzeit läuft">
          <p>{p.kind === 'work' ? f.subject ?? 'Lernen' : 'Pause'}</p>
          <b role="timer" aria-live="off">{clock(p.to - now)}</b>
          <p>Runde {p.round} von {f.rounds}</p>
          <div className="xf-bar" aria-hidden>{all.map((x) => <i key={x.from} style={{ flex: x.to - x.from }} data-rest={x.kind === 'rest' || undefined}><i style={{ width: `${Math.max(0, Math.min(1, (now - x.from) / (x.to - x.from))) * 100}%` }} /></i>)}</div>
          <button className="xp-btn" onClick={() => void stopFocus().then((n) => (setNow(Date.now()), setNote(n ? `${long(n)} gelernt.` : ''), plan()))}><Square size={18} aria-hidden />Beenden</button>
        </section>
      ) : (
        <>
          <fieldset className="xf-set">
            <legend>Minuten lernen und Pause</legend>
            <div>{KINDS.map(([name], i) => <button key={name} className="xp-btn" aria-pressed={kind === i} onClick={() => setKind(i)}>{name}</button>)}</div>
          </fieldset>
          <div className="xp-line">
            <label className="xf-pick">Runden<select value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n}>{n}</option>)}</select></label>
            {names.length > 0 && <label className="xf-pick">Fach<select value={subject} onChange={(e) => setSubject(e.target.value)}><option value="">Egal</option>{names.map((n) => <option key={n}>{n}</option>)}</select></label>}
          </div>
          <button className="xp-btn go" onClick={() => void startFocus({ work: KINDS[kind][1], rest: KINDS[kind][2], rounds, subject: subject || undefined }).then(() => (setNote(''), setNow(Date.now()), plan()))}><Play size={20} aria-hidden />Lernzeit starten</button>
        </>
      )}
      {note && <p className="xp-small" role="status">{note}</p>}
      <p className="xp-small">Heute {long(sum(today))}, diese Woche {long(sum(since))} gelernt.</p>
      <h3>Erinnere mich, wenn ich das öffne</h3>
      {!pilot && <p className="xp-small" role="status">Dafür muss Pilot an sein: Nur so sieht Ultron, welche App du öffnest. Du findest ihn in den Einstellungen.</p>}
      <div className="xp-card">
        {APPS.map(([name]) => (
          <label key={name} className="xp-row"><span>{name}</span>
            <input type="checkbox" checked={apps.includes(name)} onChange={(e) => {
              const next = e.target.checked ? [...apps, name] : apps.filter((n) => n !== name);
              setApps(next);
              void setDistractions(next);
            }} />
          </label>
        ))}
      </div>
      <style>{CSS}</style>
    </Frame>
  );
}
const CSS = `
.xf-run{display:flex;flex-direction:column;align-items:center;gap:12px;padding:28px 18px;border:1px solid var(--e);border-radius:20px;background:var(--c)}
.xf-run>b{font:300 clamp(64px,18vw,120px)/1 "Geist Variable",sans-serif;font-variant-numeric:tabular-nums;letter-spacing:-.03em}
.xf-bar{display:flex;gap:4px;width:100%;margin:8px 0}.xf-bar>i{height:10px;border-radius:5px;background:var(--e);overflow:hidden}.xf-bar>i>i{display:block;height:100%;background:var(--a)}.xf-bar>i[data-rest]>i{background:var(--m)}
.xf-set{border:0;padding:0;margin:0}.xf-set legend{padding:0 0 8px;color:var(--m);font-size:14px}.xf-set>div{display:flex;flex-wrap:wrap;gap:10px}.xf-set [aria-pressed=true]{border-color:var(--a);background:color-mix(in srgb,var(--a) 26%,transparent)}
.xf-pick{flex:1 1 160px;display:flex;flex-direction:column;gap:6px;color:var(--m);font-size:14px}
.xp .xp-card label.xp-row{padding-right:18px}
`;
