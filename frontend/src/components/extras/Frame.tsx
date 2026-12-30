/** The frame of the extras' pages: title, back, one column that scrolls, and the few parts they share. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, X } from 'lucide-react';

/** own: the pen circle on this page goes to nobody but Gemma. */
export function Frame({ title, onClose, foot, own, children }: { title: string; onClose: () => void; foot?: ReactNode; own?: boolean; children: ReactNode }) {
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus({ preventScroll: true }), []);
  return (
    <section className="xp" role="dialog" aria-modal="true" aria-labelledby="xp-title" data-private={own || undefined}>
      <style>{CSS}</style>
      <header>
        <button className="xp-ico" onClick={onClose} aria-label="Zurück"><ArrowLeft size={24} /></button>
        <h2 id="xp-title" ref={head} tabIndex={-1}>{title}</h2>
      </header>
      <div className="xp-body">{children}</div>
      {foot && <footer>{foot}</footer>}
    </section>
  );
}

/** A button that asks before it does something that can't be undone. */
export function Sure({ name, icon, ask, yes, onYes }: { name: string; icon?: ReactNode; ask: string; yes: string; onYes: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button className="xp-btn xp-bad" onClick={() => setAsking(true)}>{icon}{name}</button>;
  return (
    <div className="xp-ask" role="alertdialog" aria-label={name}>
      <p>{ask}</p>
      <div>
        <button className="xp-btn go" onClick={() => (setAsking(false), onYes())}>{yes}</button>
        <button className="xp-btn" autoFocus onClick={() => setAsking(false)}>Abbrechen</button>
      </div>
    </div>
  );
}

/** The cross at a row: the second tap deletes. */
export function Drop({ name, yes = 'Löschen', onYes }: { name: string; yes?: string; onYes: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button className="xp-ico" onClick={() => setAsking(true)} aria-label={`„${name}“ löschen`}><X size={20} /></button>;
  return <button className="xp-btn xp-bad" autoFocus onBlur={() => setAsking(false)} onClick={onYes} aria-label={`„${name}“ wirklich löschen`}>{yes}</button>;
}

const CSS = `
.xp{--a:var(--acc,#ff2a1f);--t:#fff3f0;--m:#cdaea9;--e:rgba(255,255,255,.13);--c:#1d0b0b;position:fixed;inset:0;z-index:12;display:flex;flex-direction:column;background:#0d0404;color:var(--t);color-scheme:dark;font:400 16px/1.45 "Geist Variable",Roboto,sans-serif}
.xp *{box-sizing:border-box}.xp p,.xp h2,.xp h3,.xp ul,.xp ol{margin:0}.xp ul,.xp ol{padding:0;list-style:none}.xp svg{flex:none}
.xp>header{flex:none;display:flex;align-items:center;gap:8px;padding:max(env(safe-area-inset-top),36px) 20px 12px 10px}
.xp h2{outline:none;flex:1;min-width:0;font:400 28px/1.15 "Geist Variable",sans-serif;letter-spacing:-.02em}
.xp h3{font:500 18px/1.3 "Geist Variable",sans-serif}
.xp button{color:var(--t);font:500 16px "Geist Variable",sans-serif;cursor:pointer}.xp button:active{opacity:.65}.xp button:disabled{opacity:.4;cursor:default}
.xp button:focus-visible,.xp input:focus-visible,.xp textarea:focus-visible,.xp select:focus-visible{outline:2px solid var(--a);outline-offset:2px}
.xp-ico{flex:none;display:grid;place-items:center;width:48px;height:48px;padding:0;border:0;border-radius:50%;background:none}
.xp-btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:52px;padding:0 20px;border:1px solid var(--e);border-radius:26px;background:none}
.xp-btn.go{border-color:var(--a);background:color-mix(in srgb,var(--a) 26%,transparent)}.xp .xp-bad{color:#ffb4a0}
.xp-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:18px;padding:6px 20px max(env(safe-area-inset-bottom),28px)}
.xp-body>*{flex:none;width:100%;max-width:760px;margin-inline:auto!important}
.xp-small{font-size:15px;color:var(--m);text-wrap:pretty}
.xp-card{border:1px solid var(--e);border-radius:20px;background:var(--c);overflow:hidden}.xp-card>*+*{border-top:1px solid var(--e)}
.xp-row{display:flex;align-items:center;gap:14px;min-height:60px;padding:8px 8px 8px 18px}.xp-row>span{flex:1;min-width:0;overflow-wrap:anywhere}.xp-row small{display:block;color:var(--m);font-size:14px}
.xp input[type=checkbox]:not([role=switch]){flex:none;width:24px;height:24px;accent-color:var(--a)}
.xp input:not([type=checkbox]):not([type=radio]):not([type=file]),.xp textarea,.xp select{min-width:0;min-height:52px;padding:12px 16px;border:1px solid var(--e);border-radius:16px;background:var(--c);color:var(--t);font:400 17px/1.45 "Geist Variable",sans-serif}
.xp-line{display:flex;flex-wrap:wrap;gap:10px}.xp-line>input,.xp-line>select{flex:1 1 200px}
.xp-ask{display:flex;flex-direction:column;gap:12px;padding:16px 18px;border:1px solid var(--e);border-radius:20px;background:var(--c)}.xp-ask>div{display:flex;flex-wrap:wrap;gap:10px}
.xp>footer{flex:none;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;padding:12px 20px max(env(safe-area-inset-bottom),20px);border-top:1px solid var(--e)}
`;
