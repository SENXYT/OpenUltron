import { DEVICE } from '../lib/device';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ScanLine, X } from 'lucide-react';
import { cloudNames, pcKeys } from '../lib/brain';
import { readQr, setupLink, type PhoneLink } from '../lib/phone';
import { linkCode, parseTailnetAddress, qr, readLinkCode } from '../lib/qr';
import { CAM_CSS, openCam } from './PhoneVision';

/** On the PC: the code the phone scans. Dark on white, with the quiet border readers need.
 * web: the setup link, for the phone's own camera app; else the code the Android app reads. */
export function LinkQr({ address, pairKey, web = false }: { address: string; pairKey: string; web?: boolean }) {
  const path = useMemo(() => {
    try {
      return qr((web ? setupLink : linkCode)(address, pairKey)).flatMap((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
    } catch {
      return ''; // a very long PC name: type it in instead
    }
  }, [address, pairKey, web]);
  if (!path) return null;
  return (
    <svg viewBox="0 0 45 45" role="img" aria-label="QR-Code zum Verbinden deines Tablets" shapeRendering="crispEdges" style={{ width: 220, maxWidth: '100%', borderRadius: 12, background: '#fff' }}>
      <path d={path} fill="#000" />
    </svg>
  );
}

/** Validate a manually typed PC link using the same https + *.ts.net rule as the QR code. */
export function validateManualLink(addressRaw: string, keyRaw: string): { address: string; key: string } | { error: string } {
  const address = parseTailnetAddress(addressRaw);
  if (!address) return { error: 'Nimm die Adresse mit https://…ts.net, die dein PC zeigt.' };
  const key = keyRaw.trim();
  if (!key) return { error: 'Gib den Kopplungsschlüssel ein, den dein PC zeigt.' };
  return { address, key };
}

/** In the web app: only the key. The page itself comes from the PC, so it knows the address. */
export function WebLinkSettings({ link, linked, onChange, onSave, onForget }: {
  link: PhoneLink;
  linked: boolean;
  onChange: (l: PhoneLink) => void;
  onSave: (l: PhoneLink) => void;
  onForget: () => void;
}) {
  const [tried, setTried] = useState(false);
  return (
    <form onSubmit={(e) => (e.preventDefault(), setTried(true), onSave({ ...link, key: link.key.trim() }))}>
      <p className="jv-hint" role="status">
        {linked
          ? 'Verbunden. Gleiches Gehirn, gleiche Werkzeuge und gleicher Chat wie auf deinem PC.'
          : tried && link.key
            ? 'Noch nicht verbunden. Prüfe, ob Tailscale an ist, Ultron auf deinem PC läuft und der Schlüssel der ist, den er jetzt zeigt.'
            : 'Öffne Ultron auf deinem PC, dann „Settings“, „Phone“, „Pair my phone“. Füge den Kopplungsschlüssel ein, den er zeigt.'}
      </p>
      <label>
        Kopplungsschlüssel (vom PC)
        <input type="password" value={link.key} onChange={(e) => (setTried(false), onChange({ ...link, key: e.target.value }))} autoComplete="off" />
      </label>
      <button className="jv-reset jv-go" disabled={!link.key.trim()}>Speichern und verbinden</button>
      {link.key && <button type="button" className="jv-reset" onClick={onForget}>Diesen PC vergessen</button>}
    </form>
  );
}

/** On the phone: run alone, or linked to the PC. */
export function PhoneLinkSettings(p: {
  link: PhoneLink;
  linked: boolean;
  onChange: (l: PhoneLink) => void;
  onSave: (l: PhoneLink) => void;
  onScan: () => void;
  onForget: () => void;
}) {
  const { link } = p;
  const paired = !!(link.address && link.key);
  const clouds = cloudNames(link);
  const pc = pcKeys();
  const hasPcKeys = (['nvidia', 'openrouter', 'google', 'claude', 'openai'] as const).some((k) => !!pc[k]) || !!pc.other;
  const [linkError, setLinkError] = useState('');
  const field = (k: 'address' | 'key') => ({
    value: link[k],
    onChange: (e: { target: { value: string } }) => {
      setLinkError('');
      p.onChange({ ...link, [k]: e.target.value });
    },
  });
  const saveManual = () => {
    const res = validateManualLink(link.address, link.key);
    if ('error' in res) return setLinkError(res.error);
    setLinkError('');
    p.onSave({ ...link, ...res });
  };
  return (
    <>
      <div className="ph-tabs pl-mode" role="group" aria-label="Wie Ultron läuft">
        <button aria-pressed={link.standalone} onClick={() => p.onSave({ ...link, standalone: true })}>Allein</button>
        <button aria-pressed={!link.standalone} onClick={() => p.onSave({ ...link, standalone: false })}>Mit meinem PC</button>
      </div>
      {link.standalone ? (
        <p className="jv-hint">Ultron läuft allein auf diesem {DEVICE}.</p>
      ) : (
        <>
          <p className="jv-hint" role="status">
            {p.linked
              ? `Verbunden mit ${link.address.replace('https://', '')}. Gleiches Gehirn, gleiche Werkzeuge und gleicher Chat wie auf deinem PC.`
              : paired
                ? `Dein PC antwortet nicht. Bis dahin läuft Ultron auf diesem ${DEVICE}.`
                : 'Öffne Ultron auf deinem PC, dann „Settings“, „Phone“, „Pair my phone“. Scanne den Code, den er zeigt.'}
          </p>
          <button className="jv-reset jv-go" onClick={p.onScan}>
            <ScanLine size={18} aria-hidden /> {paired ? 'Neuen Code scannen' : 'QR-Code scannen'}
          </button>
          <details>
            <summary>Lieber eintippen</summary>
            <label>
              PC-Adresse (Tailscale)
              <input {...field('address')} placeholder="https://mein-pc.tail1234.ts.net" autoCapitalize="none" />
            </label>
            <label>
              Kopplungsschlüssel (vom PC)
              <input type="password" {...field('key')} />
            </label>
            <button className="jv-reset" onClick={saveManual}>Speichern und verbinden</button>
            {linkError && <p className="jv-hint" role="alert">{linkError}</p>}
          </details>
          {paired && <button className="jv-reset" onClick={p.onForget}>Diesen PC und seine KI-Schlüssel vergessen</button>}
        </>
      )}
      <p className="jv-hint">
        {clouds.length
          ? `Ohne den PC: ${clouds.join(', ')}${hasPcKeys ? ' (Schlüssel von deinem PC kopiert)' : ''}.`
          : `Ohne den PC braucht Ultron einen kostenlosen KI-Schlüssel oder Gemma auf diesem ${DEVICE}.`}
      </p>
    </>
  );
}

/** Any other AI with an OpenAI-style address. It stays off until you switch it on, because it may cost you. */
export function OtherAi({ link, onChange, onSave }: { link: PhoneLink; onChange: (l: PhoneLink) => void; onSave: (l: PhoneLink) => void }) {
  const [saved, setSaved] = useState(false);
  const field = (k: 'cloudBase' | 'cloudKey' | 'cloudModel') => ({
    value: link[k],
    onChange: (e: { target: { value: string } }) => (setSaved(false), onChange({ ...link, [k]: e.target.value })),
  });
  return (
    <>
      <p className="jv-hint">Für jeden KI-Dienst mit OpenAI-Adresse. Dein Schlüssel bleibt auf diesem {DEVICE} und geht nur an diese Adresse.</p>
      <label>
        API-Schlüssel
        <input type="password" {...field('cloudKey')} autoComplete="off" />
      </label>
      <label>
        Modell
        <input {...field('cloudModel')} autoCapitalize="none" />
      </label>
      <label>
        API-Adresse
        <input {...field('cloudBase')} autoCapitalize="none" />
      </label>
      <button className="jv-reset jv-go" onClick={() => (onSave(link), setSaved(true))}>Speichern</button>
      <p className="jv-hint" role="status">
        {saved ? 'Gespeichert. ' : ''}Das kann Geld kosten. Sie bleibt aus, bis du sie unter „KI und Schlüssel“ einschaltest.
      </p>
    </>
  );
}

/** The back camera, looking for a QR code. onText: true when it is the one; it stops then, and *children* say what comes next. */
export function QrScanner({ title, label, wrong, stuck, onText, onExit, children }: { title: string; label: string; wrong: string; stuck: string; onText: (text: string) => boolean; onExit: () => void; children?: ReactNode }) {
  const video = useRef<HTMLVideoElement>(null);
  const take = useRef(onText);
  const [note, setNote] = useState('');

  useEffect(() => {
    let dead = false;
    let stream: MediaStream | null = null;
    void (async () => {
      try {
        const s = await openCam('back');
        if (dead) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        const v = video.current!;
        v.srcObject = s;
        await v.play();
        while (!dead) {
          const text = await readQr(v);
          if (dead) return;
          if (text && take.current(text)) return s.getTracks().forEach((t) => t.stop());
          if (text) setNote(wrong);
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch (e) {
        if (!dead) setNote((e as Error).name === 'NotAllowedError' ? 'Ultron braucht die Kamera. Erlaube sie in den Android-Einstellungen unter Apps, Mein Ultron, Berechtigungen.' : stuck);
      }
    })();
    return () => {
      dead = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [wrong, stuck]);

  return (
    <div className="pv pl-scan" role="dialog" aria-label={label}>
      <video ref={video} className="pv-cam" muted playsInline />
      <div className="pv-frame" aria-hidden><i /><i /><i /><i /></div>
      <header className="pv-top">
        <button className="ph-ico" onClick={onExit} aria-label="Scanner schließen"><X size={24} /></button>
        <b>{title}</b>
      </header>
      {children ?? (note && <p className="pv-note" role="status">{note}</p>)}
      <style>{CAM_CSS + CSS}</style>
    </div>
  );
}

/** On the phone: point the back camera at the PC's code. Links only after you say yes. */
export function PhoneScan({ onLink, onExit }: { onLink: (l: { address: string; key: string }) => void; onExit: () => void }) {
  const [found, setFound] = useState<{ address: string; key: string } | null>(null);
  return (
    <QrScanner
      title="Scanne den Code deines PCs"
      label="Scanne den Code auf deinem PC"
      wrong="Das ist kein Ultron-Code. Auf deinem PC: „Settings“, „Phone“, „Pair my phone“."
      stuck="Der Scanner ist nicht gestartet. Wähle „Lieber eintippen“."
      onText={(text) => {
        const l = readLinkCode(text);
        if (l) setFound(l);
        return !!l;
      }}
      onExit={onExit}
    >
      {found && (
        <section className="pl-ask" role="alertdialog" aria-label={`Dieses ${DEVICE} verbinden?`}>
          <h3>Mit diesem PC verbinden?</h3>
          <p>{found.address.replace('https://', '')}</p>
          <p>Ultron nutzt dann Gehirn und Werkzeuge dieses PCs, teilt seinen Chat und kopiert seine KI-Schlüssel auf dieses {DEVICE}. Sag nur ja, wenn es dein PC ist.</p>
          <button className="jv-reset jv-go" onClick={() => onLink(found)}>Ja, verbinden</button>
          <button className="jv-reset" onClick={onExit}>Nein</button>
        </section>
      )}
    </QrScanner>
  );
}

const CSS = `
.pl-scan{z-index:12}
.pl-scan .pv-top{min-height:56px;font-weight:500;font-size:17px}
.pl-scan .pv-frame{inset:0;margin:auto;width:70vw;height:70vw;max-width:340px;max-height:340px}
.pl-ask{position:absolute;left:14px;right:14px;bottom:max(env(safe-area-inset-bottom),14px);z-index:4;display:flex;flex-direction:column;gap:12px;padding:24px;border-radius:32px;background:#1d0b0b;color:var(--text)}
.pl-ask h3{margin:0;font-size:24px;font-weight:400;letter-spacing:-.02em}
.pl-ask p{margin:0;line-height:1.45;overflow-wrap:anywhere}.pl-ask p+p{color:var(--muted)}
.pl-ask .jv-reset{height:52px;border-radius:26px;border:1px solid var(--edge);background:none;color:var(--text);font:500 16px "Geist Variable",sans-serif}
`;
