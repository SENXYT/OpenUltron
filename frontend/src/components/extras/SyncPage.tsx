import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { ExternalLink, QrCode, RefreshCw, ScanLine, Unlink, X } from 'lucide-react';
import { openKeyPage } from '../../lib/brain';
import { newKey } from '../../lib/sync/box';
import { readSyncCode, repoOf, syncCode, type Code } from '../../lib/sync/code';
import { myKeys, takeKeys } from '../../lib/sync/keys';
import { connect, disconnect, pair, SYNCED, syncNow, syncState, WHY } from '../../lib/sync/sync';
import { SCAN_CSS, useCode } from '../PhoneLink';
import type { PageProps } from './ExtraPage';
import { Frame, Sure } from './Frame';

const NO_CODE = 'Das ist nicht der richtige Code. Auf deinem anderen Gerät: Einstellungen, „Alltag und Extras“, „Geräte abgleichen“, „Anderes Gerät verbinden“.';

function Scan({ onCode, onExit }: { onCode: (c: Code) => void; onExit: () => void }) {
  const { video, found, note } = useCode(readSyncCode, NO_CODE);
  return (
    <div className="pv pl-scan" role="dialog" aria-label="Scanne den Code auf deinem anderen Gerät">
      <video ref={video} className="pv-cam" muted playsInline />
      <div className="pv-frame" aria-hidden><i /><i /><i /><i /></div>
      <header className="pv-top">
        <button className="ph-ico" onClick={onExit} aria-label="Scanner schließen"><X size={24} /></button>
        <b>Scanne den Code deines anderen Geräts</b>
      </header>
      {found ? (
        <section className="pl-ask" role="alertdialog" aria-label="Geräte verbinden?">
          <h3>Mit diesem Gerät abgleichen?</h3>
          <p>{found.pair.repo}</p>
          <p>Aufgaben, Kalender und was Ultron sich merken soll, sind dann auf beiden Geräten gleich.{Object.keys(found.ai).length ? ' Deine KI-Schlüssel kommen mit.' : ''} Sag nur ja, wenn es dein eigenes Gerät ist.</p>
          <button className="jv-reset jv-go" onClick={() => onCode(found)}>Ja, verbinden</button>
          <button className="jv-reset" onClick={onExit}>Nein</button>
        </section>
      ) : note && <p className="pv-note" role="status">{note}</p>}
      <style>{SCAN_CSS}</style>
    </div>
  );
}

/** The code for the other device. It is as good as a key, so it only shows while you want it. */
function Show({ onClose }: { onClose: () => void }) {
  const mine = myKeys();
  const [ai, setAi] = useState(false);
  const [rows, setRows] = useState<string[]>([]);
  const [no, setNo] = useState('');
  useEffect(() => {
    const p = pair();
    if (p) invoke<{ rows: string }>('plugin:ultronvoice|code', { text: syncCode({ pair: p, ai: ai ? myKeys() : {} }) }).then((r) => setRows(r.rows.split('\n')), () => setNo('Der Code ließ sich nicht erzeugen.'));
  }, [ai]);
  const size = rows.length + 8;
  return (
    <div className="xp-ask">
      <p>Öffne „Mein Ultron“ auf dem anderen Gerät: Einstellungen, „Alltag und Extras“, „Geräte abgleichen“, „Code scannen“. Zeig diesen Code niemand anderem.</p>
      {rows.length > 0 && (
        <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Code für dein anderes Gerät" shapeRendering="crispEdges" style={{ width: 'min(100%, 60vh, 420px)', alignSelf: 'center', borderRadius: 12, background: '#fff' }}>
          <path d={rows.flatMap((row, y) => [...row].map((on, x) => (on === '1' ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('')} fill="#000" />
        </svg>
      )}
      {no && <p role="alert">{no}</p>}
      {Object.keys(mine).length > 0 && (
        <label className="xp-row" style={{ padding: 0 }}>
          <span>Meine KI-Schlüssel mitgeben<small>Direkt von Gerät zu Gerät, nicht über GitHub</small></span>
          <input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} />
        </label>
      )}
      <div><button className="xp-btn" onClick={onClose}>Fertig</button></div>
    </div>
  );
}

const ago = (at: number, now = Date.now()) => {
  const m = Math.round((now - at) / 60_000);
  return !at ? 'noch nie' : m < 1 ? 'gerade eben' : m < 60 ? `vor ${m} ${m === 1 ? 'Minute' : 'Minuten'}` : new Date(at).toLocaleString('de-DE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
};

export default function SyncPage({ onClose }: PageProps) {
  const [state, setState] = useState(syncState);
  const [scan, setScan] = useState(false);
  const [show, setShow] = useState(false);
  const [first, setFirst] = useState(false);
  const [name, setName] = useState('');
  const [token, setToken] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const look = () => setState(syncState());
    window.addEventListener(SYNCED, look);
    return () => window.removeEventListener(SYNCED, look);
  }, []);

  const link = useCallback(async (c: Code) => {
    setScan(false);
    setBusy(true);
    setNote('Ich verbinde …');
    const no = await connect(c.pair);
    const keys = no ? 0 : takeKeys(c.ai);
    setNote(no ? WHY[no] : `Verbunden.${keys ? ` ${keys} KI-Schlüssel übernommen.` : ''}`);
    if (!no) (setFirst(false), setToken(''));
    setBusy(false);
  }, []);
  const go = () => {
    const repo = repoOf(name);
    if (!repo) return setNote('Schreib deinen GitHub-Namen oder die Adresse des Speichers.');
    if (!/^[\w-]{20,300}$/.test(token.trim())) return setNote('Der Zugangsschlüssel sieht nicht richtig aus. Er beginnt mit „github_pat_“.');
    void link({ pair: { repo, token: token.trim(), key: newKey() }, ai: {} });
  };

  if (scan) return <Scan onCode={(c) => void link(c)} onExit={() => setScan(false)} />;
  return (
    <Frame title="Geräte abgleichen" own onClose={onClose}>
      <p className="xp-small">Aufgaben, Hausaufgaben, Kalender, Noten und was Ultron sich merken soll, sind auf Handy und Tablet gleich. Alles wird auf dem Gerät verschlossen und liegt dann in einem privaten Speicher bei GitHub. GitHub kann es nicht lesen. Tagebuch, private Chats, deine Schriftproben und Passwörter bleiben auf dem Gerät.</p>
      {state.on ? (
        <>
          <div className="xp-card">
            <div className="xp-row"><span>{state.busy ? 'Ich gleiche ab …' : state.why ? 'Der Abgleich klappt gerade nicht' : 'Alles ist abgeglichen'}<small>{state.why ? WHY[state.why] : `Zuletzt ${ago(state.at)}`}</small></span></div>
          </div>
          <button className="xp-btn go" disabled={state.busy} onClick={() => void syncNow()}><RefreshCw size={20} aria-hidden />Jetzt abgleichen</button>
          {show ? <Show onClose={() => setShow(false)} /> : <button className="xp-btn" onClick={() => setShow(true)}><QrCode size={20} aria-hidden />Anderes Gerät verbinden</button>}
          <Sure name="Trennen" icon={<Unlink size={20} aria-hidden />} ask="Dieses Gerät gleicht dann nicht mehr ab. Was hier steht, bleibt hier." yes="Ja, trennen" onYes={() => void disconnect().then(() => setNote('Getrennt.'))} />
        </>
      ) : (
        <>
          <button className="xp-btn go" disabled={busy} onClick={() => setScan(true)}><ScanLine size={20} aria-hidden />Code vom anderen Gerät scannen</button>
          <button className="xp-btn" disabled={busy} aria-expanded={first} onClick={() => setFirst(!first)}>Erstes Gerät einrichten</button>
          {first && (
            <ol className="xp-card" style={{ counterReset: 'n' }}>
              <li className="xp-step">
                <p><b>1. Speicher anlegen.</b> Melde dich bei GitHub an. Der Name ist „ultron-abgleich“. Wähle „Private“ und tippe auf „Create repository“.</p>
                <button className="xp-btn" onClick={() => void openKeyPage('syncrepo')}><ExternalLink size={20} aria-hidden />GitHub öffnen</button>
              </li>
              <li className="xp-step">
                <p><b>2. Zugangsschlüssel machen.</b> „Expiration“: „No expiration“. „Repository access“: „Only select repositories“, dann „ultron-abgleich“. „Permissions“: „Contents“ auf „Read and write“. Dann „Generate token“ und kopieren. Damit kommt Ultron nur an diesen einen Speicher.</p>
                <button className="xp-btn" onClick={() => void openKeyPage('synctoken')}><ExternalLink size={20} aria-hidden />GitHub öffnen</button>
              </li>
              <li className="xp-step">
                <p><b>3. Hier eintragen.</b></p>
                <label>Dein GitHub-Name<input value={name} onChange={(e) => setName(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} /></label>
                <label>Zugangsschlüssel<input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" placeholder="github_pat_…" /></label>
                <button className="xp-btn go" disabled={busy || !name.trim() || !token.trim()} onClick={go}>Verbinden</button>
              </li>
            </ol>
          )}
        </>
      )}
      {note && <p className="xp-small" role="status">{note}</p>}
      <style>{'.xp-step{display:flex;flex-direction:column;align-items:flex-start;gap:12px;padding:16px 18px}.xp-step label{width:100%;display:flex;flex-direction:column;gap:6px}.xp-step input{width:100%}'}</style>
    </Frame>
  );
}
