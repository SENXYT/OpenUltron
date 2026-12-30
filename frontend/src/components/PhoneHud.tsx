import { DEVICE } from '../lib/device';
import { onBackButtonPress } from '@tauri-apps/api/app';
import '@fontsource-variable/geist';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Activity, ArrowUp, Camera, Check, Crosshair, GraduationCap, Loader, Lock, LockOpen, Mic, Orbit, Pencil, PersonStanding, Play, Plus, Settings2, Square, Trash2, X } from 'lucide-react';
import { useSteps } from '../lib/steps';
import { MAIN, type Chats } from '../lib/chats';
import { onNativePhone } from '../lib/phone';
import { countsToday } from '../lib/limits';
import { allowPilot } from '../lib/pilot';
import { lessons, unlearn, type Lesson } from '../lib/teach';

/**
 * The tablet's face: the living core, the chat and one glass dock. Held sideways the chat
 * stands beside the core, upright below it; a keyboard or a split screen only makes them smaller.
 * What a linked PC does waits in a bottom sheet.
 * Only the layout lives here: UltronPage keeps the brain, voice and state for PC and phone.
 */
type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';
type Line = { role: 'user' | 'ultron' | 'system'; text: string; meta?: string; own?: boolean };
export type Sheet = 'activity' | 'pc';

const IDEAS = ['Plane meinen Tag', 'Was gibt es Neues in den Nachrichten?', 'Erklär mir etwas Spannendes'];

/** Android's back button closes the top layer (settings, sheet, camera) before leaving the app. */
export function useBack(open: boolean, closeTop: () => void) {
  const close = useRef(closeTop);
  close.current = closeTop;
  useEffect(() => {
    if (!open || !onNativePhone()) return; // nothing to close: Android leaves the app as usual
    const listener = onBackButtonPress(() => close.current());
    return () => void listener.then((l) => l.unregister()).catch(() => undefined);
  }, [open]);
}

function greeting(name: string) {
  const h = new Date().getHours();
  return `${h >= 4 && h < 11 ? 'Guten Morgen' : h >= 11 && h < 18 ? 'Hallo' : 'Guten Abend'}${name ? `, ${name}` : ''}`;
}

const TEACH = 'Ich bringe dir etwas bei: ';

/** What you taught Ultron, with every step it will do. Nothing to show: nothing on the screen. */
/** Can Pilot run on this phone: too old, not allowed yet, or ready. */
export type PilotCard = 'old' | 'off' | 'ready';

function Lessons({ onRun }: { onRun: (name: string) => void }) {
  const [list, setList] = useState<Lesson[]>([]);
  const load = () => void lessons().then(setList);
  useEffect(load, []);
  if (!list.length) return null;
  return (
    <div className="ph-lessons">
      <h3>Das hast du mir beigebracht</h3>
      {list.map((l) => (
        <details key={l.name}>
          <summary>{l.name}</summary>
          <ol>{l.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
          <div className="ph-give">
            <button onClick={() => onRun(l.name)}><Play size={16} aria-hidden /> Ausführen</button>
            <button onClick={() => window.confirm(`„${l.name}“ vergessen?`) && void unlearn(l.name).then(load)}><Trash2 size={16} aria-hidden /> Vergessen</button>
          </div>
        </details>
      ))}
    </div>
  );
}

/** Pick, start, rename and delete a saved chat. */
export function ChatBar(p: {
  linked: boolean;
  chats: Chats;
  onChat: (id: string) => void;
  onNewChat: () => void;
  onRenameChat: (id: string, title: string) => void;
  onDeleteChat: (id: string) => void;
  onPrivateChat: (id: string, on: boolean) => void;
}) {
  const { open, list } = p.chats;
  const chat = list.find((c) => c.id === open);
  const title = chat?.title || 'Neuer Chat';
  const rename = () => {
    const name = window.prompt('Name für diesen Chat', title);
    if (name?.trim()) p.onRenameChat(open, name);
  };
  const remove = () => {
    const pc = open === MAIN && p.linked ? ' Dein PC behält seine Kopie.' : '';
    if (window.confirm(`„${title}“ löschen? Das geht nicht rückgängig.${pc}`)) p.onDeleteChat(open);
  };
  return (
    <div className="ph-chats">
      <select value={open} onChange={(e) => p.onChat(e.target.value)} aria-label="Gespeicherte Chats">
        {list.map((c) => <option key={c.id} value={c.id}>{c.title || 'Neuer Chat'}</option>)}
      </select>
      {onNativePhone() && (
        <button className={`ph-ico ${chat?.private ? 'on' : ''}`} onClick={() => p.onPrivateChat(open, !chat?.private)} aria-pressed={!!chat?.private} aria-label="Privat: nur Gemma antwortet">
          {chat?.private ? <Lock size={20} /> : <LockOpen size={20} />}
        </button>
      )}
      <button className="ph-ico" onClick={rename} aria-label="Chat umbenennen"><Pencil size={20} /></button>
      <button className="ph-ico" onClick={remove} aria-label="Chat löschen"><Trash2 size={20} /></button>
      <button className="ph-ico" onClick={p.onNewChat} aria-label="Neuer Chat"><Plus size={22} /></button>
    </div>
  );
}

export function PhoneHud(p: Parameters<typeof ChatBar>[0] & {
  phase: Phase;
  by: string; // the AI that answered last
  local: boolean; // Gemma, on this phone, is answering
  log: Line[];
  heard: string;
  callMe: string;
  name: string; // Ultron, or what you call him
  look: 'orb' | 'humanoid';
  waking: boolean; // the humanoid is loading
  vision: boolean;
  pilot: boolean;
  confirm: boolean; // a reply waits for your yes
  onPilot: () => void;
  draft: string;
  orb: ReactNode;
  activity: ReactNode;
  pc: ReactNode;
  sheet: Sheet | null;
  onSheet: (s: Sheet | null) => void;
  onLook: () => void;
  onVision: () => void;
  onSettings: () => void;
  onBrains: () => void; // the settings page for the AIs
  onCore: () => void;
  onDraft: (s: string) => void;
  onAsk: (s: string) => void;
}) {
  const { phase, log } = p;
  const native = onNativePhone(); // Pilot, lessons and the humanoid need the Android app
  const chatRef = useRef<HTMLDivElement>(null);
  const [talked, setTalked] = useState(false); // since opening: old history isn't a headline
  useEffect(() => {
    if (phase === 'thinking' || phase === 'speaking') setTalked(true); // an instant answer never thinks
  }, [phase]);
  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight });
  }, [log, p.heard, p.vision, p.chats.open]);

  const doing = useSteps();
  const last = log[log.length - 1];
  const reply = [...log].reverse().find((l) => l.role === 'ultron' && l.text)?.text ?? '';
  const asked = [...log].reverse().find((l) => l.role === 'user')?.text ?? '';
  const waiting = phase === 'thinking' && !(last?.role === 'ultron' && last.text);
  const secret = !!p.chats.list.find((c) => c.id === p.chats.open)?.private;
  // The camera covers the chat, so what was said is shown over its picture.
  const head = p.vision ? p.heard || (waiting ? asked : talked ? reply : '') : p.heard || (log.length ? '' : greeting(p.callMe));
  const size = head.length < 70 ? 'l' : head.length < 190 ? 'm' : 's';
  const state = { idle: 'Tippe auf die Kugel und sprich', listening: 'Ich höre zu', thinking: p.local ? `Ich denke auf dem ${DEVICE} nach. Die erste Antwort dauert am längsten.` : 'Ich denke nach', speaking: 'Ich spreche' }[phase];
  const busy = phase === 'thinking' || phase === 'speaking';
  const typed = !!p.draft.trim();
  const note = p.waking ? 'Die Figur wird geladen. Dafür braucht sie Internet.' : p.vision && last?.role === 'system' ? last.text : '';
  const counts = Object.entries(countsToday()).sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n}`).join(', ');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!typed) return;
    p.onAsk(p.draft.trim());
    p.onDraft('');
    (document.activeElement as HTMLElement | null)?.blur(); // keyboard away: the answer needs the room
  };

  return (
    <div className={`ph ${p.vision ? 'ph-seeing' : ''}`}>
      <style>{CSS}</style>
      <div className="ph-aura" aria-hidden />

      <header className="ph-top">
        <div className="ph-id">
          <b>{p.name.toUpperCase()}</b>
          {native && !p.linked ? (
            <button onClick={p.onBrains} aria-label="KI und Schlüssel öffnen">
              {p.by ? `${p.by} antwortet` : 'Bereit'}{counts && ` · heute: ${counts}`}
            </button>
          ) : (
            <span className={p.linked ? 'on' : ''}>{p.linked ? 'Mit deinem PC verbunden' : 'Nicht verbunden'}</span>
          )}
        </div>
        {native && (
          <button className="ph-ico" onClick={p.onLook} aria-label={p.look === 'orb' ? 'Figur zeigen' : 'Kugel zeigen'}>
            {p.look === 'orb' ? <PersonStanding size={22} /> : <Orbit size={22} />}
          </button>
        )}
        {p.linked && (
          <button className="ph-ico" onClick={() => p.onSheet('activity')} aria-label="Was dein PC macht">
            <Activity size={22} />
          </button>
        )}
        <button className="ph-ico" onClick={p.onSettings} aria-label="Einstellungen">
          <Settings2 size={22} />
        </button>
      </header>

      <div className="ph-main">
      <div className="ph-stage">
      <button className="ph-core" onClick={p.onCore} aria-label={phase === 'idle' ? 'Sprechen' : phase === 'listening' ? 'Zuhören beenden' : 'Unterbrechen'}>
        <svg viewBox="0 0 400 400" aria-hidden>
          <circle cx="200" cy="200" r="190" strokeWidth="6" strokeDasharray="1 8.95" />
          <circle cx="200" cy="200" r="176" strokeWidth="1.5" strokeDasharray="120 1000" className="arc" />
        </svg>
        {p.orb}
      </button>

      {(head || note || !p.vision) && (
        <section className="ph-say" aria-live="polite">
          <p className="ph-state">{state}</p>
          {native && phase === 'thinking' && doing.length > 0 && (
            <div className="ph-steps">
              <ol>
                {doing.slice(-4).map((s, i) => (
                  <li key={`${i}${s.text}`} className={s.is}>
                    {s.is === 'now' ? <Loader size={16} aria-label="Läuft" /> : s.is === 'done' ? <Check size={16} aria-label="Fertig" /> : <X size={16} aria-label="Ging nicht" />}
                    {s.text}
                  </li>
                ))}
              </ol>
              <button onClick={p.onCore}><Square size={14} fill="currentColor" aria-hidden /> Stopp</button>
            </div>
          )}
          {head && <p className={`ph-head ph-${size} ${waiting ? 'ph-wait' : ''}`}>{head}</p>}
          {note && <p className="ph-note" role="status">{note}</p>}
        </section>
      )}

      {!talked && !log.length && !p.vision && (
        <div className="ph-ideas">
          <button onClick={p.onVision}><Camera size={16} aria-hidden /> Frag zu dem, was du siehst</button>
          {native && <button onClick={p.onPilot}><Crosshair size={16} aria-hidden /> Pilot: Ich bediene das {DEVICE} für dich</button>}
          {native && <button onClick={() => (p.onDraft(TEACH), document.getElementById('ph-input')?.focus())}><GraduationCap size={16} aria-hidden /> Bring mir etwas bei</button>}
          {IDEAS.map((i) => <button key={i} onClick={() => p.onAsk(i)}>{i}</button>)}
        </div>
      )}
      </div>

      {!p.vision && (
        <section className="ph-chat" aria-label="Chat">
          <ChatBar {...p} />
          {secret && <p className="ph-secret"><Lock size={15} aria-hidden /> Privat: Nur Gemma antwortet. Nichts davon geht an eine Online-KI.</p>}
          <div className="ph-body" ref={chatRef} role="log" tabIndex={0} aria-label="Verlauf">
            {log.length ? (
              log.map((l, i) => (
                <div key={i} className={`ph-msg ph-${l.role}`} data-private={l.own}>
                  <p>{l.text || '···'}</p>
                  {l.meta && l.role === 'ultron' && <small>{l.meta}</small>}
                </div>
              ))
            ) : (
              <p className="ph-empty">Hier steht, was wir besprechen.</p>
            )}
          </div>
          {p.confirm && (
            <div className="ph-confirm">
              <button className="on" onClick={() => p.onAsk('Senden')}>Senden</button>
              <button onClick={() => p.onAsk('Nicht senden')}>Nicht senden</button>
            </div>
          )}
        </section>
      )}
      </div>

      <form className={`ph-dock ph-dock-${phase}`} onSubmit={submit}>
        <button type="button" className={`ph-ico ${p.vision ? 'on' : ''}`} onClick={p.onVision} aria-pressed={p.vision} aria-label={p.vision ? 'Kamera schließen' : 'Kamera öffnen'}>
          <Camera size={22} />
        </button>
        {native && (
          <button type="button" className={`ph-ico ${p.pilot ? 'on' : ''}`} onClick={p.onPilot} aria-pressed={p.pilot} aria-label={p.pilot ? 'Pilot ausschalten' : 'Pilot einschalten'}>
            <Crosshair size={22} />
          </button>
        )}
        <label className="sr-only" htmlFor="ph-input">Nachricht an {p.name}</label>
        <input id="ph-input" value={p.draft} onChange={(e) => p.onDraft(e.target.value)} placeholder={p.pilot ? 'Was soll ich tun?' : p.vision ? 'Frag dazu etwas' : `Frag ${p.name}`} autoComplete="off" enterKeyHint="send" />
        {typed ? (
          <button type="submit" className="ph-go" aria-label="Senden"><ArrowUp size={24} /></button>
        ) : (
          <button type="button" className="ph-go" onClick={p.onCore} aria-label={busy ? 'Stopp' : phase === 'listening' ? 'Zuhören beenden' : 'Sprechen'}>
            {busy ? <Square size={18} fill="currentColor" /> : phase === 'listening' ? <span className="ph-bars" aria-hidden><i /><i /><i /><i /></span> : <Mic size={24} />}
          </button>
        )}
      </form>

      {p.sheet && (
        <div className="ph-scrim" onClick={() => p.onSheet(null)}>
          <section className="ph-sheet" role="dialog" aria-label="Dein PC" onClick={(e) => e.stopPropagation()}>
            <header>
              <div className="ph-tabs" role="tablist">
                {(['activity', 'pc'] as const).map((t) => (
                  <button key={t} role="tab" aria-selected={p.sheet === t} onClick={() => p.onSheet(t)}>
                    {{ activity: 'Verlauf', pc: 'Mein PC' }[t]}
                  </button>
                ))}
              </div>
              <button className="ph-ico" onClick={() => p.onSheet(null)} aria-label="Schließen"><X size={22} /></button>
            </header>
            <div className="ph-body" role="tabpanel">
              {p.sheet === 'activity' && p.activity}
              {p.sheet === 'pc' && p.pc}
            </div>
          </section>
        </div>
      )}

    </div>
  );
}

/** What you see when you tap Pilot: what it does, what is missing, and its button. */
export function PilotSheet({ state, away, onClose, onStart, onRun }: { state: PilotCard; away: string; onClose: () => void; onStart: () => void; onRun: (task: string) => void }) {
  return (
    <div className="ph-scrim ph-over" onClick={onClose}>
      <section className="ph-sheet ph-pilot" role="dialog" aria-modal="true" aria-labelledby="ph-pilot" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2 id="ph-pilot">Pilot</h2>
          <button className="ph-ico" onClick={onClose} aria-label="Schließen"><X size={22} /></button>
        </header>
        <div className="ph-body">
          {state === 'ready' && away && <p className="ph-note" role="status">{away}</p>}
          <PilotAbout state={state} onRun={onRun} />
        </div>
        {!(state === 'ready' && away) && <PilotButton state={state} onStart={onStart} />}
      </section>
    </div>
  );
}

function PilotAbout({ state, onRun }: { state: PilotCard; onRun: (task: string) => void }) {
  if (state === 'old') return <p>Pilot braucht Android 11 oder neuer.</p>;
  if (state === 'off')
    return (
      <div className="ph-about">
        <p>Erlaube Pilot einmal: Öffne in den Bedienungshilfen von Android <b>Installierte Apps</b>, dann <b>Ultron Pilot</b>, und schalte ihn ein. Komm danach hierher zurück.</p>
        <p>Ist er schon an und geht trotzdem nicht? Schalte ihn aus und wieder ein.</p>
        <p>Ist er grau? Öffne in den Android-Einstellungen die App-Info von Mein Ultron, tippe auf die drei Punkte und dann auf „Eingeschränkte Einstellungen zulassen“.</p>
      </div>
    );
  return (
    <div className="ph-about">
      <p>Pilot schickt die Wörter auf deinem Bildschirm an die KI, die ihn steuert. Er fragt vor dem Senden, Kaufen und Löschen, tippt nie Passwörter und öffnet keine Banking-Apps. Mit STOPP hältst du ihn an. Drückst du zweimal schnell Leiser, hört er auch auf.</p>
      <Lessons onRun={onRun} />
    </div>
  );
}
function PilotButton({ state, onStart }: { state: PilotCard; onStart: () => void }) {
  if (state === 'old') return null;
  return state === 'off' ? (
    <button className="ph-start" onClick={() => void allowPilot()}>Android-Einstellungen öffnen</button>
  ) : (
    <button className="ph-start" onClick={onStart}>Pilot starten</button>
  );
}

const CSS = `
.jv-phone{--text:#fff3f0;--muted:#cdaea9;--glass:rgba(34,12,12,.62);--edge:rgba(255,255,255,.13);--warm:#ff9a5a;--spring:cubic-bezier(.2,.9,.25,1.15);
  background:#050102;font-family:"Geist Variable",Roboto,system-ui,sans-serif;-webkit-tap-highlight-color:transparent}
.jv-phone .jv-splash .jv-brand{font:300 30px/1 "Geist Variable",sans-serif;letter-spacing:.34em;margin-right:-.34em}
.jv-phone .jv-splash .jv-sub{font-family:"Geist Variable",sans-serif}
.jv-phone button:active{opacity:.65}
.jv-phone .jv-grid{display:none}
.ph{position:absolute;inset:0;z-index:1;display:flex;flex-direction:column;
  padding:max(env(safe-area-inset-top),36px) 0 max(env(safe-area-inset-bottom),20px)}
.ph>*{position:relative}
.ph-aura{position:absolute!important;inset:0;z-index:-1;pointer-events:none;overflow:hidden;transition:opacity .8s;opacity:.55}
.ph-aura::before,.ph-aura::after{content:"";position:absolute;width:130vw;height:62vh;left:-15vw;bottom:-34vh;border-radius:50%;will-change:transform;
  background:radial-gradient(closest-side,color-mix(in srgb,var(--acc) 62%,transparent),transparent);animation:ph-drift 13s ease-in-out infinite alternate}
.ph-aura::after{width:90vw;height:44vh;left:35vw;bottom:-26vh;background:radial-gradient(closest-side,color-mix(in srgb,var(--warm) 42%,transparent),transparent);animation:ph-drift 9s ease-in-out infinite alternate-reverse}
.jv-listening .ph-aura,.jv-speaking .ph-aura{opacity:1}
.jv-thinking .ph-aura{opacity:.85}
.jv-thinking .ph-aura::before,.jv-thinking .ph-aura::after{animation-duration:2.4s}
@keyframes ph-drift{from{transform:translate3d(-7%,4%,0) scale(1)}to{transform:translate3d(9%,-7%,0) scale(1.12)}}
.jv-look-humanoid .ph-aura{opacity:.35}
.ph-top{display:flex;align-items:center;gap:8px;padding:8px 12px 8px 22px}
.ph-id{flex:1;min-width:0}
.ph-id button{display:block;max-width:100%;min-height:32px;margin:0 0 -8px;padding:3px 0 8px;border:0;background:none;color:var(--muted);font:400 13px/1.4 "Geist Variable",sans-serif;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ph-id b{display:block;font-weight:500;font-size:15px;letter-spacing:.26em}
.ph-id span{display:flex;align-items:center;gap:7px;margin-top:3px;font-size:13px;color:var(--muted)}
.ph-id span::before{content:"";width:7px;height:7px;border-radius:50%;border:1.5px solid var(--muted)}
.ph-id span.on::before{border-color:#4be08a;background:#4be08a}
.ph-ico{flex:none;display:grid;place-items:center;width:48px;height:48px;padding:0;border:0;border-radius:50%;background:none;color:var(--text);transition:background .2s,opacity .12s}
.ph-ico.on{background:var(--text);color:#1a0505}
.ph-main{flex:1;min-height:0;display:flex;flex-direction:column}
.ph-main>*,.ph-stage>*{position:relative}
.ph-stage{flex:none;min-width:0;display:flex;flex-direction:column}
.ph-chat{flex:1;min-height:0;min-width:0;display:flex;flex-direction:column;width:100%;max-width:760px;margin:0 auto}
.ph-secret{flex:none;display:flex;align-items:center;gap:8px;margin:0 18px 8px;padding:9px 14px;border-radius:14px;background:var(--glass);font-size:14px;line-height:1.4;color:var(--text)}.ph-secret svg{flex:none}
.ph-core{align-self:center;flex:0 1 auto;display:block;width:min(86vw,36dvh);aspect-ratio:1;min-height:0;margin:0;padding:0;border:0;background:none;border-radius:50%}
.ph-core .jv-canvas{position:absolute;inset:0;width:100%;height:100%}
/* no taps: as it turns, the ring's square corners reach over the top buttons */
.ph-core svg{pointer-events:none;position:absolute;inset:3%;width:94%;height:94%;fill:none;stroke:var(--acc);opacity:.34;animation:jv-rot 90s linear infinite;transition:opacity .5s}
.ph-core svg .arc{opacity:0;transition:opacity .4s;transform-origin:center;stroke:var(--warm);stroke-linecap:round}
.jv-thinking .ph-core svg{opacity:.8}
.jv-thinking .ph-core svg .arc{opacity:1;animation:jv-rot 1.3s linear infinite}
.jv-look-humanoid .ph-core{opacity:0}
.jv-phone:not(.jv-vision-full) .jv-humanoid{bottom:auto;height:58%}
.jv-look-humanoid .ph::after{content:"";position:absolute;inset:auto 0 0;height:52%;z-index:-1;background:linear-gradient(transparent,rgba(5,1,2,.92) 62%);pointer-events:none}
.ph-say{flex:0 1 auto;min-height:0;display:flex;flex-direction:column;align-items:center;padding:4px 26px 12px;text-align:center}
.ph-state{margin:0 0 6px;font-size:14px;color:var(--muted)}
.jv-listening .ph-state,.jv-speaking .ph-state{color:color-mix(in srgb,var(--acc) 45%,#fff)}
.ph-head{margin:0;max-width:34ch;min-height:0;overflow-y:auto;overflow-wrap:anywhere;text-wrap:balance;font-weight:300;letter-spacing:-.02em;color:var(--text);scrollbar-width:none;animation:ph-up .5s var(--spring)}
.ph-l{font-size:33px;line-height:1.16}.ph-m{font-size:23px;line-height:1.32;letter-spacing:-.01em}.ph-s{max-height:30dvh;font-size:18px;line-height:1.45;font-weight:400;letter-spacing:0;text-wrap:pretty}
.ph-wait{background:linear-gradient(100deg,rgba(255,243,240,.62) 35%,#fff 50%,rgba(255,243,240,.62) 65%) 0/260% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:ph-shine 1.7s linear infinite}
@keyframes ph-shine{from{background-position:130% 0}to{background-position:-30% 0}}
@keyframes ph-up{from{opacity:0;transform:translateY(14px)}}
.ph-note{margin:14px 0 0;padding:10px 16px;border-radius:16px;background:var(--glass);font-size:14px;line-height:1.45;color:var(--text)}
.ph-confirm{flex:none;display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:8px 14px 14px}
.ph-confirm button{height:56px;border:1px solid var(--edge);border-radius:28px;background:var(--glass);color:var(--text);font:500 16px "Geist Variable",sans-serif}
.ph-confirm .on{border:0;color:#fff;background:linear-gradient(150deg,color-mix(in srgb,var(--acc) 78%,var(--warm)),color-mix(in srgb,var(--acc) 72%,#000))}
.ph-steps{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px 18px;margin:0 0 10px}
.ph-steps ol{display:flex;flex-direction:column;gap:4px;margin:0;padding:0;list-style:none;text-align:left}
.ph-steps li{display:flex;align-items:center;gap:8px;font-size:14px;color:var(--muted)}.ph-steps li.now{color:var(--text)}.ph-steps li.failed{opacity:.7}
.ph-steps li.now svg{animation:ph-turn 1.2s linear infinite}@keyframes ph-turn{to{transform:rotate(360deg)}}
.ph-steps button{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 18px;border:1px solid var(--edge);border-radius:22px;background:var(--glass);color:var(--text);font:500 15px "Geist Variable",sans-serif}
@media (prefers-reduced-motion:reduce){.ph-steps li.now svg{animation:none}}
.ph-ideas{flex:none;display:flex;gap:8px;overflow-x:auto;padding:0 16px 14px;scrollbar-width:none;scroll-snap-type:x proximity;scroll-padding:16px}
.ph-ideas button,.pv-asks button{flex:none;display:inline-flex;align-items:center;gap:8px;height:48px;padding:0 18px;border:1px solid var(--edge);border-radius:24px;background:var(--glass);color:var(--text);font:400 15px "Geist Variable",sans-serif;scroll-snap-align:start}
.ph-dock{flex:none;display:flex;align-items:center;gap:4px;margin:0 14px 6px;padding:7px;border-radius:36px;background:var(--glass);backdrop-filter:blur(22px) saturate(1.5);box-shadow:inset 0 1px 0 rgba(255,255,255,.16),inset 0 0 0 1px var(--edge),0 12px 40px rgba(0,0,0,.5)}
.ph-dock::before{content:"";position:absolute;inset:-14px 6%;z-index:-1;border-radius:50px;background:linear-gradient(90deg,var(--acc),var(--warm),var(--acc)) 0/200% 100%;filter:blur(24px);opacity:.16;transition:opacity .5s;animation:ph-flow 5s linear infinite}
.ph-dock-listening::before,.ph-dock-speaking::before{opacity:.45}
.ph-dock-thinking::before{opacity:.5;animation-duration:1.4s}
@keyframes ph-flow{to{background-position:200% 0}}
.ph-dock input{flex:1;min-width:0;height:56px;padding:0 6px;border:0;background:none;color:var(--text);font:400 17px "Geist Variable",sans-serif}
.ph-dock input:focus-visible{outline:none!important}
.ph-dock:focus-within{box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--acc) 70%,#fff),0 12px 40px rgba(0,0,0,.5)}
.ph-dock input::placeholder{color:var(--muted);opacity:1}
.ph-go{flex:none;display:grid;place-items:center;width:56px;height:56px;padding:0;border:0;border-radius:50%;color:#fff;background:linear-gradient(150deg,color-mix(in srgb,var(--acc) 78%,var(--warm)),color-mix(in srgb,var(--acc) 72%,#000));box-shadow:inset 0 1px 1px rgba(255,255,255,.4);transition:border-radius .35s var(--spring)}
.ph-dock-thinking .ph-go,.ph-dock-speaking .ph-go{border-radius:19px}
.ph-bars{display:flex;align-items:center;gap:4px;height:24px}
.ph-bars i{width:4px;height:100%;border-radius:2px;background:#fff;transform:scaleY(.3);animation:ph-bar .8s ease-in-out infinite alternate}
.ph-bars i:nth-child(2){animation-delay:-.5s}.ph-bars i:nth-child(3){animation-delay:-.2s}.ph-bars i:nth-child(4){animation-delay:-.7s}
@keyframes ph-bar{to{transform:scaleY(1)}}
.ph-scrim{position:absolute!important;inset:0;z-index:5;display:flex;align-items:flex-end;background:rgba(0,0,0,.6);animation:jv-fade .2s}
.ph-sheet{display:flex;flex-direction:column;width:100%;max-width:640px;margin:0 auto;height:78dvh;border-radius:32px 32px 0 0;background:#170808;box-shadow:inset 0 1px 0 rgba(255,255,255,.14);animation:ph-rise .42s cubic-bezier(.2,.9,.25,1)}
@keyframes ph-rise{from{transform:translateY(100%)}}
.ph-sheet>header{display:flex;align-items:center;justify-content:space-between;padding:14px 12px 10px 16px}
.ph-tabs{display:flex;padding:4px;border-radius:28px;background:rgba(255,255,255,.07)}
.ph-tabs button{min-height:48px;padding:0 17px;border:0;border-radius:24px;background:none;color:var(--muted);font:500 15px "Geist Variable",sans-serif;transition:background .25s,color .25s}
.ph-tabs button[aria-selected=true],.ph-tabs button[aria-pressed=true]{background:var(--text);color:#1a0505}
.ph-chats{flex:none;display:flex;align-items:center;gap:4px;padding:0 12px 8px 18px}
.ph-chats select{flex:1;min-width:0;height:48px;padding:0 14px;border:1px solid var(--edge);border-radius:16px;background:#1d0b0b;color:var(--text);font:400 16px "Geist Variable",sans-serif;text-overflow:ellipsis}
.ph-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:10px;padding:8px 18px max(env(safe-area-inset-bottom),24px)}
.ph-msg p{margin:0}.ph-msg small{display:block;margin-top:3px;font-size:12px;color:var(--muted)}
.ph-msg{flex:none;margin:0;max-width:86%;font-size:16px;line-height:1.5;overflow-wrap:anywhere}
.ph-msg.ph-user{align-self:flex-end;padding:11px 16px;border-radius:22px 22px 6px 22px;background:color-mix(in srgb,var(--acc) 34%,#1c0808)}
.ph-msg.ph-ultron{align-self:flex-start;padding:4px 0}
.ph-msg.ph-system{align-self:center;text-align:center;font-size:14px;color:var(--muted)}
.ph-about{display:flex;flex-direction:column;gap:8px;width:100%}
.ph-give{display:flex;gap:8px;padding:0 16px}
.ph-give button{flex:1;height:48px;border:1px solid var(--edge);border-radius:24px;background:var(--glass);color:var(--text);font:500 15px "Geist Variable",sans-serif}
.ph-over{z-index:11}.ph-sheet.ph-pilot{height:auto;max-height:88dvh;padding-bottom:max(env(safe-area-inset-bottom),20px)}.ph-pilot h2{margin:0;padding-left:8px;font:400 26px/1.2 "Geist Variable",sans-serif}.ph-pilot .ph-lessons{padding:0}.ph-pilot p{margin:0;font-size:16px;line-height:1.5}
.ph-start{flex:none;height:54px;margin:0 16px;border:0;border-radius:27px;background:var(--text);color:#1a0505;font:600 17px "Geist Variable",sans-serif}
.ph-lessons{padding:0 16px}.ph-lessons h3{margin:6px 0;font:500 17px "Geist Variable",sans-serif}
.ph-lessons summary{min-height:48px;display:flex;align-items:center;font-size:16px;overflow-wrap:anywhere}.ph-lessons summary::after{content:"+";margin-left:auto;padding-left:12px;font-size:22px;color:var(--muted)}.ph-lessons details[open]>summary::after{content:"–"}
.ph-lessons ol{list-style:decimal;margin:0 0 12px;padding-left:22px;font-size:15px;line-height:1.6;color:var(--muted)}.ph-lessons .ph-give{padding:0 0 12px}.ph-lessons .ph-give button{display:inline-flex;align-items:center;justify-content:center;gap:8px}
.ph-empty{margin:auto;max-width:28ch;text-align:center;font-size:16px;line-height:1.5;color:var(--muted)}
.ph-body .jv-feed{max-height:none;gap:16px}
.ph-body .jv-feed b,.ph-body .jv-feed time,.ph-body .jv-meter span,.ph-body .jv-meter b,.ph-body dt{font-family:"Geist Variable",sans-serif;font-size:14px;letter-spacing:0;text-transform:none}
.ph-body .jv-feed b{color:var(--text)}.ph-body .jv-feed span{font-size:14px}
.ph-body .jv-meters{grid-template-columns:1fr;gap:18px}
.ph-body dl{display:grid;grid-template-columns:auto 1fr;gap:12px;margin:10px 0 0;font-size:15px}
.ph-body dt{color:var(--muted)}.ph-body dd{margin:0;text-align:right;overflow-wrap:anywhere}
.ph-seeing .ph-core,.ph-seeing .ph-aura,.ph-seeing .ph-top{display:none}.ph-seeing .ph-main{flex:none}
.ph-seeing{pointer-events:none;justify-content:flex-end}.ph-seeing>*{pointer-events:auto}
.ph-seeing .ph-say{margin:0 14px 78px;padding:16px 20px;border-radius:26px;background:rgba(14,4,4,.78);text-align:left;align-items:flex-start}
.ph-seeing .ph-head{max-width:none;font-size:18px;line-height:1.42;font-weight:400;letter-spacing:0;max-height:30dvh;text-wrap:pretty}
.ph-seeing .ph-note{margin:0;padding:0;background:none}
.jv-phone .jv-drawer{width:100%;border:0;background:#0d0404;gap:22px;padding:max(env(safe-area-inset-top),36px) 20px max(env(safe-area-inset-bottom),28px)}
.jv-phone .jv-drawer h2{font:400 28px/1 "Geist Variable",sans-serif;letter-spacing:-.02em;text-transform:none;color:var(--text)}
.jv-phone .jv-drawer label,.jv-phone .jv-drawer fieldset{font-size:15px}
.jv-phone .jv-drawer legend{font-size:18px;font-weight:500;color:var(--text);margin-bottom:12px}
.jv-phone .jv-drawer select,.jv-phone .jv-drawer label>input:not([type]),.jv-phone .jv-drawer label>input[type=password]{width:100%;min-width:0;height:52px;padding:0 14px;border:1px solid var(--edge);border-radius:16px;background:#1d0b0b;color:var(--text);font:400 16px "Geist Variable",sans-serif}
.jv-phone .jv-drawer .jv-icon{width:48px;height:48px;border-radius:50%;border:0;background:rgba(255,255,255,.08)}
.jv-phone .jv-drawer .jv-reset{height:52px;border-radius:26px;border-color:var(--edge);color:var(--text);font:500 15px "Geist Variable",sans-serif}
.jv-phone .pl-mode button{flex:1}
.jv-phone [role=switch]{appearance:none;flex:none;position:relative;width:56px;height:32px;margin:0;border-radius:16px;background:rgba(255,255,255,.16);transition:background .2s}
.jv-phone [role=switch]::before{content:"";position:absolute;inset:-8px}
.jv-phone [role=switch]::after{content:"";position:absolute;left:4px;top:4px;width:24px;height:24px;border-radius:50%;background:var(--text);transition:transform .2s}
.jv-phone [role=switch]:checked{background:var(--acc)}.jv-phone [role=switch]:checked::after{transform:translateX(24px)}
.jv-phone .jv-drawer .jv-go{display:flex;align-items:center;justify-content:center;gap:10px}
.jv-phone .jv-drawer details{display:flex;flex-direction:column;gap:14px;border-top:1px solid var(--edge)}
.jv-phone .jv-drawer details>*{margin-bottom:14px}.jv-phone .jv-drawer details .jv-reset{width:100%}
.jv-phone .jv-drawer summary{min-height:48px;display:flex;align-items:center;margin:0;color:var(--text)}
.jv-phone .jv-drawer summary::after{content:"+";margin-left:auto;font-size:24px;font-weight:300;color:var(--muted)}.jv-phone .jv-drawer details[open]>summary::after{content:"–"}
.jv-phone .jv-drawer .jv-hint{font-size:15px;line-height:1.45}
.jv-phone .jv-swatches{justify-content:space-between;gap:4px}
.ph-ideas::-webkit-scrollbar,.ph-head::-webkit-scrollbar,.pv-asks::-webkit-scrollbar{display:none}
/* upright with the keyboard open, or a flat split screen: the chat needs the room */
@media (max-height:700px){.ph-ideas{display:none}.ph-l{font-size:24px}.ph-core{width:22dvh}}
@media (max-height:460px){.ph{padding-top:max(env(safe-area-inset-top),12px)}.ph-stage{display:none}.ph-seeing .ph-stage{display:flex}}
/* sideways: the chat stands beside the core */
@media (min-width:700px) and (min-aspect-ratio:5/4){
.ph:not(.ph-seeing) .ph-main{flex-direction:row}
.ph:not(.ph-seeing) .ph-stage{display:flex;flex:1 1 46%;justify-content:center}
.ph:not(.ph-seeing) .ph-chat{flex:1 1 54%;max-width:none;margin:0 14px 12px 0;border:1px solid var(--edge);border-radius:28px;padding-top:10px;background:rgba(20,7,7,.5)}
.ph-core{width:min(42vw,56dvh)}
.ph:not(.ph-seeing) .ph-ideas{flex-wrap:wrap;justify-content:center;overflow:visible}
.ph:not(.ph-seeing) .ph-dock{width:calc(100% - 28px);max-width:980px;align-self:center}
.jv-phone:not(.jv-vision-full) .jv-humanoid{right:54%;height:100%}
.jv-look-humanoid .ph::after{display:none}
}
@media (min-width:700px) and (min-aspect-ratio:5/4) and (max-height:560px){.ph-core{width:min(34vw,44dvh)}.ph-ideas{display:none!important}.ph-say{padding-bottom:4px}}
@media (prefers-reduced-motion:reduce){.ph *,.ph *::before,.ph *::after{animation:none!important}.ph-wait{background:none;color:var(--text)}}
`;
