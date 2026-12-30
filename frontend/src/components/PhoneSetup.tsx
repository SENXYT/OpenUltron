import { DEVICE } from '../lib/device';
import { useEffect, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Check, KeyRound, Monitor, Smartphone, X } from 'lucide-react';
import { cloudNames, copyPcKeys, errorText, forgetPaidPcKeys, FREE, gemmaDelete, gemmaFirst, gemmaGet, gemmaState, keyOwner, openKeyPage, pasteKey, pcKeys, tryKey, type GemmaState, type Paid, type Provider } from '../lib/brain';
import { clockOf, countsToday, restsUntil, wakeAll } from '../lib/limits';
import { CLOUDS, orderOf, type Brain } from '../lib/models';
import type { PhoneLink } from '../lib/phone';

export type SetupStep = 'start' | 'key' | 'gemma';
const PAID: Paid[] = ['claude', 'openai', 'other'];
const nameOf = (b: Brain | Paid) => (b === 'gemma' ? `Gemma auf dem ${DEVICE}` : b === 'other' ? 'Andere KI' : CLOUDS[b].name);
const SIGN_IN: Record<Provider, string> = {
  openrouter: 'Kostenlos, ohne Kreditkarte.',
  nvidia: 'Kostenlos. Vielleicht fragt die Seite nach deiner Handynummer.',
  google: 'Kostenlos, ohne Kreditkarte, und gut mit Fotos. Im Gratis-Tarif darf Google deine Eingaben verwenden, um seine Produkte zu verbessern. Hast du dort eine Abrechnung eingeschaltet, kostet es Geld.',
  groq: 'Kostenlos, ohne Kreditkarte, und sehr schnell. Etwa 100 Fragen am Tag je Modell.',
  claude: 'Du bezahlst bei Anthropic, was du verbrauchst.',
  openai: 'Du bezahlst bei OpenAI, was du verbrauchst.',
};
const MAKE: Record<Provider, string> = { openrouter: 'Create Key', nvidia: 'Generate API Key', google: 'API-Schlüssel erstellen', groq: 'Create API Key', claude: 'Create Key', openai: 'Create new secret key' };

/** Gemma's download, looked at every second. */
export function useGemma(): GemmaState | null {
  const [gemma, setGemma] = useState<GemmaState | null>(null);
  useEffect(() => {
    const look = () => void gemmaState().then(setGemma);
    look();
    const id = setInterval(look, 1000);
    return () => clearInterval(id);
  }, []);
  return gemma;
}

/** First run on the tablet: three ways, none needs the others. Later the same steps are pages in Settings. */
export function PhoneSetup(p: { link: PhoneLink; step: SetupStep; onStep: (s: SetupStep) => void; onSave: (l: PhoneLink) => void; onScan: () => void; onClose: () => void }) {
  const { link, step, onStep: setStep } = p;
  const gemma = useGemma();
  const clouds = cloudNames(link);
  const ready = clouds.length > 0 || gemma?.state === 'ready';
  return (
    <div className="pu" role="dialog" aria-modal="true" aria-label="Ultron einrichten">
      <header>
        {step === 'start' ? <span /> : <button className="ph-ico" onClick={() => setStep('start')} aria-label="Zurück"><ArrowLeft size={24} /></button>}
        <button className="ph-ico" onClick={p.onClose} aria-label="Einrichten schließen"><X size={24} /></button>
      </header>
      {step === 'start' && (
        <>
          <h2>Womit soll ich denken?</h2>
          <p>Wähle eins aus. Alles geht kostenlos, und du kannst den Rest später dazunehmen.</p>
          <button className="pu-way" onClick={p.onScan}>
            <Monitor size={26} aria-hidden />
            <span><b>Meinen PC verbinden</b><small>Nur wenn Ultron dort schon läuft. Scanne dann seinen Code.</small></span>
          </button>
          <button className="pu-way" onClick={() => setStep('key')}>
            {clouds.length ? <Check size={26} aria-hidden /> : <KeyRound size={26} aria-hidden />}
            <span><b>KI-Schlüssel</b><small>{clouds.length ? `Bereit: ${clouds.join(', ')}` : 'Kostenlos von Google, NVIDIA, OpenRouter oder Groq.'}</small></span>
          </button>
          <button className="pu-way" onClick={() => setStep('gemma')}>
            {gemma?.state === 'ready' ? <Check size={26} aria-hidden /> : <Smartphone size={26} aria-hidden />}
            <span><b>Auf dem {DEVICE}</b><small>{gemma?.state === 'ready' ? 'Bereit: Google Gemma' : 'Google Gemma. Ohne Schlüssel, privat, geht ohne Internet. 2,5 GB.'}</small></span>
          </button>
          <button className={ready ? 'jv-reset jv-go' : 'jv-reset'} onClick={p.onClose}>{ready ? 'Fertig' : 'Später'}</button>
        </>
      )}
      {step === 'key' && (
        <>
          <h2>Deine KI-Schlüssel</h2>
          <KeyStep link={link} onSave={p.onSave} />
        </>
      )}
      {step === 'gemma' && (
        <>
          <h2>Gemma auf dem {DEVICE}</h2>
          <GemmaStep link={link} gemma={gemma} onSave={p.onSave} onDone={() => setStep('start')} />
        </>
      )}
      <style>{SETUP_CSS}</style>
    </div>
  );
}

/** Every AI service in its own section: its key, and a switch once it has one. A paid one asks before it goes on. */
export function KeyStep({ link, onSave }: { link: PhoneLink; onSave: (l: PhoneLink) => void }) {
  const [open, setOpen] = useState<Provider | null>(null);
  const [asking, setAsking] = useState<Paid | null>(null);
  const [key, setKey] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [paidBusy, setPaidBusy] = useState(false);
  const [paidNote, setPaidNote] = useState('');
  const pc = pcKeys();
  const show = (p: Provider | null) => (setOpen(p), setKey(''), setNote(''));

  const add = async (raw: string) => {
    const k = raw.trim();
    const owner = keyOwner(k);
    setKey(k);
    if (!owner) return setNote('Das ist kein KI-Schlüssel. So fangen sie an: Google AQ. oder AIza, NVIDIA nvapi-, OpenRouter sk-or-, Groq gsk_, Claude sk-ant-api, OpenAI sk-proj-.');
    setBusy(true);
    setNote('Ich prüfe ihn …');
    const problem = await tryKey(link, owner, k);
    setBusy(false);
    if (problem) return setNote(problem);
    wakeAll(); // a new key starts fresh
    onSave({ ...link, [owner]: k });
    show(null);
    if (!FREE.includes(owner)) setAsking(owner as Paid);
  };
  const flip = (b: Provider | 'other', on: boolean) => {
    if (FREE.includes(b as Provider)) onSave({ ...link, off: on ? link.off.filter((x) => x !== b) : [...link.off, b as Provider] });
    else if (on) {
      setPaidNote('');
      setAsking(b as Paid);
    } else {
      forgetPaidPcKeys();
      onSave({ ...link, paid: '' });
    }
  };
  const enablePaid = async (b: Paid) => {
    setPaidNote('');
    const cur = pcKeys();
    const hasOwn = b === 'other' ? !!link.cloudKey : !!link[b];
    const hasCopied = b === 'other' ? !!cur.other : !!cur[b];
    if (!hasOwn && !hasCopied) {
      if (!link.address || !link.key) {
        return setPaidNote('Füge unten zuerst einen Schlüssel hinzu.');
      }
      setPaidBusy(true);
      const ok = await copyPcKeys(link.address, link.key, true);
      setPaidBusy(false);
      const latest = pcKeys();
      const copied = ok && (b === 'other' ? !!latest.other : !!latest[b]);
      if (!copied) {
        return setPaidNote(`Dein PC hat keinen Schlüssel für ${nameOf(b)} geschickt. Füge unten einen hinzu.`);
      }
    }
    onSave({ ...link, paid: b });
    setAsking(null);
  };

  const order = orderOf(link.order);
  const move = (b: Brain, by: -1 | 1) => {
    const next = [...order];
    const i = next.indexOf(b);
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onSave({ ...link, order: next });
  };
  const counts = countsToday();
  /** Every model of it rests: from when it may answer again. */
  const rests = (b: Provider) => {
    const back = CLOUDS[b].text.map((m) => restsUntil(`${CLOUDS[b].name} ${m}`));
    return back.every(Boolean) ? Math.min(...back) : 0;
  };

  return (
    <>
      <p>Ich frage von oben nach unten. Ist ein Gratis-Limit erreicht, antwortet die nächste KI, und später geht es von selbst zurück. Eine bezahlte KI nutze ich nur, wenn du sie einschaltest. Dann antwortet sie zuerst.</p>
      {([...order, ...PAID] as (Brain | Paid)[]).map((b) => {
        const at = order.indexOf(b as Brain);
        const arrows = at >= 0 && (
          <span className="pu-order">
            <button className="ph-ico" disabled={!at} onClick={() => move(b as Brain, -1)} aria-label={`${nameOf(b)} früher fragen`}><ArrowUp size={20} /></button>
            <button className="ph-ico" disabled={at === order.length - 1} onClick={() => move(b as Brain, 1)} aria-label={`${nameOf(b)} später fragen`}><ArrowDown size={20} /></button>
          </span>
        );
        if (b === 'gemma')
          return (
            <section key={b} className="pu-ai" aria-label={nameOf(b)}>
              <div>
                <span className="pu-name"><b>{nameOf(b)}</b><small>Privat, ohne Internet · heute {counts.Gemma ?? 0} Anfragen</small></span>
                {arrows}
              </div>
            </section>
          );
        const free = FREE.includes(b as Provider);
        const pcHasAvail = !free && !!pc.paid_available?.includes(b as Paid);
        const mine = b === 'other' ? link.cloudKey : link[b];
        const hasCopied = !!(mine || pc[b]);
        const has = hasCopied || pcHasAvail;
        if (b === 'other' && !has) return null; // added in Settings, AI and keys, "Andere KI"
        const name = nameOf(b);
        const on = hasCopied && (free ? !link.off.includes(b as Provider) : link.paid === b);
        const keySource = mine ? 'Schlüssel da' : pc[b] ? 'Schlüssel vom PC' : 'Schlüssel auf dem PC';
        const until = on && b !== 'other' ? rests(b) : 0;
        const n = counts[b === 'other' ? 'Deine KI' : name] ?? 0;
        return (
          <section key={b} className="pu-ai" aria-label={name}>
            <div>
              <button onClick={() => b !== 'other' && show(open === b ? null : b)} aria-expanded={open === b}>
                <b>{name}</b>
                <small>
                  {free ? 'Kostenlos' : 'Kostet Geld'} · {!has ? 'Schlüssel hinzufügen' : `${keySource}, ${on ? 'an' : 'aus'}`}
                  {has && ` · heute ${n} ${n === 1 ? 'Anfrage' : 'Anfragen'}`}
                  {until > 0 && ` · Limit erreicht, wieder ab ${clockOf(until)}`}
                </small>
              </button>
              {arrows}
              {has && <input type="checkbox" role="switch" checked={on} onChange={(e) => flip(b, e.target.checked)} aria-label={`${name} benutzen`} />}
            </div>
            {asking === b && (
              <div className="pu-cost" role="alertdialog" aria-label={`${name} benutzen?`}>
                <p><b>Das kostet Geld.</b> Jede Antwort von {name} wird über dein Konto dort bezahlt.</p>
                <button className="jv-reset jv-go" disabled={paidBusy} onClick={() => void enablePaid(b as Paid)}>
                  {paidBusy ? 'Schlüssel wird geholt …' : `Ja, ${name} benutzen`}
                </button>
                <button className="jv-reset" disabled={paidBusy} onClick={() => (setAsking(null), setPaidNote(''))}>Aus lassen</button>
                {paidNote && <p role="status">{paidNote}</p>}
              </div>
            )}
            {open === b && (
              <>
                <ol>
                  <li>
                    Öffne {name} und melde dich an. {SIGN_IN[b]}
                    <button className="jv-reset jv-go" onClick={() => void openKeyPage(b).catch((e) => setNote(errorText(e)))}>{name} öffnen</button>
                  </li>
                  <li>Tippe auf <b>{MAKE[b]}</b>, gib irgendeinen Namen ein und kopiere den Schlüssel.</li>
                  <li>
                    Komm hierher zurück und füge ihn ein.
                    <button className="jv-reset jv-go" disabled={busy} onClick={() => void pasteKey().then(add).catch((e) => setNote(errorText(e)))}>Schlüssel einfügen</button>
                  </li>
                </ol>
                <form onSubmit={(e) => (e.preventDefault(), void add(key))}>
                  <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Oder hier eintippen" aria-label="KI-Schlüssel" autoComplete="off" />
                  {key && <button className="jv-reset" disabled={busy}>Hinzufügen</button>}
                </form>
                <p role="status">{note || `Der Schlüssel bleibt verschlüsselt auf dem ${DEVICE} und geht nur an diesen Dienst.`}</p>
                {mine && <button className="jv-reset" onClick={() => (onSave({ ...link, [b]: '', paid: link.paid === b ? '' : link.paid }), show(null))}>Schlüssel entfernen</button>}
              </>
            )}
          </section>
        );
      })}
    </>
  );
}

export function GemmaStep({ link, gemma, onSave, onDone }: { link: PhoneLink; gemma: GemmaState | null; onSave: (l: PhoneLink) => void; onDone?: () => void }) {
  const [note, setNote] = useState('');
  const s = gemma?.state ?? 'none';
  const pct = Math.min(100, Math.round((gemma?.done ?? 0) * 100));
  const get = () => (setNote(''), void gemmaGet().catch((e) => setNote(errorText(e))));
  return (
    <>
      <p>Diese kostenlose KI von Google läuft direkt auf dem {DEVICE}. Sie antwortet und sieht Bilder ohne Internet, und Privates beantwortet nur sie. Die Online-KIs sind klüger und schonen den Akku.</p>
      {gemma?.lowMemory && s !== 'ready' && <p className="pu-warn">Dieses Gerät hat weniger als 6 GB Arbeitsspeicher. Gemma kann sehr langsam sein oder abstürzen.</p>}
      {(s === 'none' || s === 'failed') && (
        <>
          {s === 'failed' && !note && <p role="status">Der Download wurde nicht fertig. Versuch es noch einmal.</p>}
          <button className="jv-reset jv-go" onClick={get}>Herunterladen (2,5 GB, im WLAN)</button>
        </>
      )}
      {(s === 'loading' || s === 'waiting' || s === 'checking') && (
        <>
          <progress max={100} value={s === 'checking' ? 100 : pct} aria-label="Download von Gemma" />
          <p role="status">
            {s === 'checking' ? 'Ich prüfe den Download …' : s === 'waiting' ? `Wartet auf WLAN (${pct} %). Bist du schon im WLAN? Dann zählt das ${DEVICE} es vielleicht als getaktet, wie einen Hotspot. Stell es in den WLAN-Einstellungen auf „Nicht getaktet“.` : `${pct} %. Du kannst Ultron verlassen, es lädt weiter.`}
          </p>
        </>
      )}
      {s === 'ready' && (
        <>
          <label className="pu-check">
            <input type="checkbox" checked={gemmaFirst(link)} onChange={(e) => onSave({ ...link, order: orderOf(e.target.checked ? ['gemma', ...link.order.filter((b) => b !== 'gemma')] : link.order.filter((b) => b !== 'gemma')) })} />
            <span><b>Gemma immer zuerst fragen</b><small>Aus: Gemma hilft, wenn das Internet fehlt, alle Limits erreicht sind oder etwas privat ist.</small></span>
          </label>
          {onDone && <button className="jv-reset jv-go" onClick={onDone}>Fertig</button>}
        </>
      )}
      {s !== 'none' && s !== 'checking' && (
        <button className="jv-reset" onClick={() => void gemmaDelete()}>{s === 'ready' ? 'Entfernen (macht 2,5 GB frei)' : 'Abbrechen'}</button>
      )}
      <p role="alert">{note}</p>
    </>
  );
}

export const SETUP_CSS = `
.pu{position:absolute;inset:0;z-index:11;display:flex;flex-direction:column;gap:16px;overflow-y:auto;padding:max(env(safe-area-inset-top),36px) 20px max(env(safe-area-inset-bottom),28px);background:#0d0404;color:var(--text);font:400 16px/1.45 "Geist Variable",sans-serif}
.pu>header{display:flex;justify-content:space-between;flex:none}
.pu h2{margin:0 0 -4px;font-size:32px;font-weight:300;line-height:1.15;letter-spacing:-.02em}
.pu p{margin:0;color:var(--muted)}.pu p:empty{display:none}.pu .pu-warn{color:#ffb4a0}
.pu-way{display:flex;align-items:center;gap:18px;flex:none;min-height:96px;padding:18px 20px;border:1px solid var(--edge);border-radius:28px;background:#1d0b0b;color:var(--text);text-align:left;font:inherit}
.pu-way:active{background:#2c1010}.pu-way svg{flex:none;color:var(--acc)}
.pu b{font-weight:500}.pu-way b{font-size:18px}.pu small{display:block;margin-top:2px;font-size:15px;line-height:1.4;color:var(--muted)}
.pu .jv-reset{flex:none;width:100%;min-height:52px;border:1px solid var(--edge);border-radius:26px;background:none;color:var(--text);font:500 16px "Geist Variable",sans-serif}
.pu .jv-go{border-color:var(--acc);background:color-mix(in srgb,var(--acc) 22%,transparent)}.pu .jv-reset:disabled{opacity:.5}
.pu-ai{flex:none;display:flex;flex-direction:column;gap:16px;padding:6px 20px;border:1px solid var(--edge);border-radius:28px;background:#1d0b0b}
.pu-ai>div:first-child{display:flex;align-items:center;gap:16px}.pu-ai>div:first-child>button{flex:1;min-width:0;min-height:60px;padding:0;border:0;background:none;color:var(--text);text-align:left;font:inherit}
.pu-ai>div:first-child>.pu-name{flex:1;min-width:0;padding:8px 0}.pu-name b{display:block}.pu-order{flex:none;display:flex}.pu-order .ph-ico{width:44px}.pu-order .ph-ico:disabled{opacity:.25}
.pu-ai>:last-child:not(:first-child){margin-bottom:14px}.pu-cost{display:flex;flex-direction:column;gap:12px}.pu-cost p{color:#ffb4a0}
.pu ol{margin:0;padding:0;list-style:none;counter-reset:s;display:flex;flex-direction:column;gap:18px}
.pu li{position:relative;padding-left:42px;counter-increment:s}
.pu li::before{content:counter(s);position:absolute;left:0;top:-3px;width:28px;height:28px;border-radius:50%;background:rgba(255,255,255,.1);text-align:center;font-size:15px;line-height:28px}
.pu li .jv-reset{margin-top:12px}
.pu form{display:flex;gap:10px}.pu form .jv-reset{width:auto;padding:0 22px}
.pu input[type=password]{flex:1;min-width:0;height:52px;padding:0 18px;border:1px solid var(--edge);border-radius:26px;background:#1d0b0b;color:var(--text);font:inherit}
.pu progress{width:100%;height:8px;accent-color:var(--acc)}
.pu-check{display:flex;gap:16px;align-items:center;min-height:56px}.pu-check input{flex:none;width:24px;height:24px;accent-color:var(--acc)}
`;
