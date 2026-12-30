/** The tablet on its charger: a big clock, the weather, what comes next, and the orb to talk to. */
import { useEffect, useState } from 'react';
import { X, Zap } from 'lucide-react';
import { events, type Event } from '../../lib/extras/calendar';
import { dockChoice, dockMine, isNight, power, screen, type Power } from '../../lib/extras/dock';
import { openTasks } from '../../lib/extras/tasks';
import { day0, DAYS } from '../../lib/extras/when';
import { forecast, SKY } from '../../lib/skills';
import { liveState } from '../../lib/live';
import { OrbView } from '../OrbView';
import type { PageProps } from './ExtraPage';

type Sky = { place: string; now: number; what: string; low: number; high: number; rain: number };
const two = (n: number) => String(n).padStart(2, '0');

export default function DockPage({ onClose, talk }: PageProps) {
  const [c] = useState(dockChoice);
  const [mine] = useState(dockMine);
  const [now, setNow] = useState(() => new Date());
  const [sky, setSky] = useState<Sky | null>(null);
  const [next, setNext] = useState<Event[]>([]);
  const [cable, setCable] = useState<Power | null>(null);
  const [locked, setLocked] = useState(true); // until we know better
  const dark = c.night && isNight(now);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(new Date());
      timer = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
    };
    tick();
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    screen(true, dark);
    return () => screen(false);
  }, [dark]);
  useEffect(() => {
    let dead = false;
    const weather = async () => {
      const f = await forecast('', AbortSignal.timeout(12_000)).catch(() => null);
      if (!dead && f) setSky({ place: f.at.name, now: Math.round(f.c.temperature_2m), what: SKY[f.c.weather_code] ?? 'wechselhaft', low: Math.round(f.d.temperature_2m_min[0]), high: Math.round(f.d.temperature_2m_max[0]), rain: f.d.precipitation_probability_max[0] });
    };
    const often = async () => {
      const t = new Date();
      const [p, l, list] = await Promise.all([power(), liveState(), c.events ? events(t, day0(t, 2)) : []]);
      if (dead) return;
      setCable(p);
      setLocked(l?.locked !== false);
      setNext(Array.isArray(list) ? list.filter((e) => e.end > t.getTime()).slice(0, 4) : []);
    };
    void weather();
    void often();
    const a = setInterval(() => void weather(), 30 * 60_000);
    const b = setInterval(() => void often(), 30_000);
    return () => ((dead = true), clearInterval(a), clearInterval(b));
  }, [c.events]);
  // It came with the cable, it goes with the cable.
  const [plugged, setPlugged] = useState(false);
  useEffect(() => {
    if (cable?.charging) setPlugged(true);
    else if (cable && plugged && !mine) onClose();
  }, [cable, plugged, mine, onClose]);

  const at = (e: Event) => {
    const s = new Date(e.start);
    const day = s < day0(now, 1) ? '' : `${DAYS[s.getDay()].slice(0, 2)} `;
    return e.allDay ? `${day}ganztägig` : `${day}${s.getHours()}:${two(s.getMinutes())}`;
  };
  const tasks = locked ? 0 : openTasks().length;
  // Never two minutes in the same place: a still picture burns into the screen.
  const m = now.getHours() * 60 + now.getMinutes();
  const shift = `translate(${((m * 7) % 23) - 11}px,${((m * 5) % 19) - 9}px)`;
  const said = talk.phase === 'speaking' || talk.phase === 'thinking' ? talk.words : talk.heard;
  return (
    <section className={dark ? 'xd dark' : 'xd'} role="dialog" aria-modal="true" aria-label="Ladegerät-Modus" data-private>
      <style>{CSS}</style>
      <button className="xd-x" onClick={onClose} aria-label="Uhr schließen"><X size={24} /></button>
      <div className="xd-in" style={{ transform: shift }}>
        <button className="xd-orb" onClick={talk.tap} aria-label={talk.phase === 'idle' ? 'Sprechen' : 'Aufhören'}><OrbView phase={talk.phase} accent={talk.accent} still={dark && talk.phase === 'idle'} /></button>
        <div className="xd-now">
          <time className="xd-clock" dateTime={now.toISOString()}>{now.getHours()}<i>:</i>{two(now.getMinutes())}</time>
          <p className="xd-day">{now.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          {said && <p className="xd-said" aria-live="polite">{said}</p>}
          {!dark && !said && (
            <>
              {sky && <p className="xd-sky"><b>{sky.now}°</b> {sky.what} in {sky.place}<small>{sky.low} bis {sky.high}°{sky.rain >= 30 ? `, ${sky.rain} % Regen` : ''}</small></p>}
              {!locked && next.length > 0 && <ul className="xd-next" aria-label="Nächste Termine">{next.map((e) => <li key={`${e.id}${e.start}`}><time>{at(e)}</time><span>{e.title || 'ohne Titel'}</span></li>)}</ul>}
              {tasks > 0 && <p className="xd-small">{tasks === 1 ? 'Eine offene Aufgabe' : `${tasks} offene Aufgaben`}</p>}
            </>
          )}
          {cable && cable.percent >= 0 && <p className="xd-small">{cable.charging && <Zap size={16} aria-hidden />}{cable.percent} %{cable.charging && (cable.percent >= 100 ? ', voll' : ', lädt')}</p>}
        </div>
      </div>
    </section>
  );
}

const CSS = `
.xd{--a:var(--acc,#ff2a1f);position:fixed;inset:0;z-index:12;display:grid;grid-template-columns:minmax(0,1fr);place-items:center;overflow:hidden;background:#000;color:#fff3f0;font:400 18px/1.4 "Geist Variable",Roboto,sans-serif}
.xd *{box-sizing:border-box}.xd p,.xd ul{margin:0;padding:0;list-style:none}
.xd button{border:0;padding:0;background:none;color:inherit;cursor:pointer}.xd button:focus-visible{outline:2px solid var(--a);outline-offset:2px}
.xd-x{position:absolute;z-index:1;top:max(env(safe-area-inset-top),20px);right:20px;display:grid;place-items:center;width:56px;height:56px;border-radius:50%;opacity:.45}
.xd-in{display:flex;align-items:center;justify-content:center;gap:clamp(16px,5vw,80px);width:100%;padding:24px clamp(20px,5vw,72px);transition:transform 2s}
.xd-orb{flex:none;width:min(40vw,72vh);aspect-ratio:1;border-radius:50%}.xd-orb canvas{display:block;width:100%;height:100%}
.xd-now{flex:0 1 560px;min-width:0;display:flex;flex-direction:column;gap:clamp(8px,2vh,18px)}
.xd-clock{font:200 clamp(80px,min(17vw,30vh),240px)/.95 "Geist Variable",sans-serif;letter-spacing:-.05em;font-variant-numeric:tabular-nums}.xd-clock i{font-style:normal;color:var(--a)}
.xd-day{font-size:clamp(20px,2.4vw,30px)}
.xd-sky{font-size:20px;color:#e8cfca}.xd-sky b{font-size:28px;font-weight:400;color:#fff3f0}.xd-sky small{display:block;font-size:16px;color:#cdaea9}
.xd-next{display:flex;flex-direction:column;gap:8px;padding-top:4px!important}.xd-next li{display:flex;gap:16px}.xd-next time{flex:0 0 7.5em;color:#cdaea9;font-variant-numeric:tabular-nums}.xd-next span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.xd-said{font-size:22px;max-height:36vh;overflow-y:auto}
.xd-small{display:flex;align-items:center;gap:6px;font-size:16px;color:#cdaea9}
.xd.dark{color:#8a2a22}.xd.dark :is(.xd-small,.xd-said,.xd-clock i){color:#8a2a22}.xd.dark .xd-orb{opacity:.25}.xd.dark .xd-x{opacity:.25}
@media (max-aspect-ratio:1/1){.xd-in{flex-direction:column}.xd-orb{width:min(66vw,40vh)}.xd-now{flex:none;width:100%;align-items:center;text-align:center}.xd-next{text-align:left;max-width:100%}.xd-clock{font-size:clamp(80px,min(30vw,22vh),260px)}}
@media (prefers-reduced-motion:reduce){.xd-in{transition:none}}
`;
