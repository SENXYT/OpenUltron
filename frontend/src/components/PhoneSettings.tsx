import { DEVICE } from '../lib/device';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, AudioLines, ChevronRight, CircleHelp, Crosshair, Ear, ExternalLink, KeyRound, MessageSquareText, Monitor, Palette, PenLine, Sparkles, Drama, type LucideIcon } from 'lucide-react';
import { cloudNames, errorText, openKeyPage, why } from '../lib/brain';
import { onWebPhone, type PhoneLink } from '../lib/phone';
import { paceLine, paces } from '../lib/pace';
import { APP_VERSION, NOTES, type Notes } from '../lib/releaseNotes';
import { candidates, isProven, testPilot } from '../lib/pilotTest';
import { pilotRoutes } from '../lib/pilot';
import { nameOf, TONES } from '../lib/character';
import type { PageId } from '../lib/extras/types';
import type { Settings } from '../pages/UltronPage';
import type { Live } from '../lib/live';
import { BackgroundSettings } from './BackgroundSettings';
import { OtherAi, PhoneLinkSettings, WebLinkSettings } from './PhoneLink';
import { EarsStep } from './EarsStep';
import { CharacterSettings } from './CharacterSettings';
import { ExtrasSettings } from './extras/ExtrasSettings';
import { GemmaStep, KeyStep, SETUP_CSS, useGemma } from './PhoneSetup';

/**
 * Settings on the phone, laid out like Android's own: a short menu with the current value under
 * each name, every topic on its own page, and "About and help" last. The PC keeps its drawer.
 */
export type SettingsPage = 'menu' | 'ai' | 'gemma' | 'other' | 'pilot' | 'live' | 'pc' | 'voice' | 'talk' | 'who' | 'look' | 'extras' | 'about' | 'help' | 'notes' | 'pace';
const PARENT: Partial<Record<SettingsPage, SettingsPage>> = { gemma: 'ai', other: 'ai', help: 'about', notes: 'about', pace: 'about' };
/** Where "back" goes; null closes Settings. */
export const pageBefore = (page: SettingsPage): SettingsPage | null => (page === 'menu' ? null : PARENT[page] ?? 'menu');

const TITLES: Record<SettingsPage, string> = {
  menu: 'Einstellungen',
  ai: 'KI und Schlüssel',
  gemma: `Gemma auf dem ${DEVICE}`,
  other: 'Andere KI',
  pilot: 'Pilot',
  live: 'Hintergrund',
  pc: 'Dein PC',
  voice: 'Stimme und Sprache',
  talk: 'Gespräch',
  who: 'Charakter',
  look: 'Aussehen',
  extras: 'Alltag und Extras',
  about: 'Info und Hilfe',
  help: 'Was du sagen kannst',
  notes: 'Was ist neu',
  pace: 'Tempo',
};
const LANGS: Record<Settings['lang'], string> = {
  'de-DE': 'Deutsch',
  'en-GB': 'Englisch (UK)',
  'en-US': 'Englisch (USA)',
  'en-IN': 'Englisch (Indien)',
  'hi-IN': 'Hindi',
  'pt-BR': 'Portugiesisch (Brasilien)',
  'es-ES': 'Spanisch',
  'it-IT': 'Italienisch',
};
type LookId = Settings['orb'] | 'humanoid';
const LOOKS: [LookId, string, string][] = [
  ['neural', 'Neuronale Kugel', 'Die Kugel, die auf alles reagiert'],
  ['classic', 'Netz-Kugel', 'Ein leuchtendes Netz. Braucht weniger Akku'],
  ['humanoid', 'Figur', 'Das Hologramm. Braucht Internet'],
];
const lookOf = (s: Settings): LookId => (s.look === 'humanoid' ? 'humanoid' : s.orb);
const HELP: [title: string, text: string, say?: string][] = [
  ['Sprechen', 'Tippe auf die Kugel und sprich, oder schreib unten.', 'Wie wird das Wetter in Köln?'],
  ['Sofortbefehle', 'Wecker, Timer, Musik, Lautstärke und Apps öffnen gehen sofort und ohne KI.', 'Stell einen Timer auf 10 Minuten'],
  ['Im Hintergrund', 'Schalte unter Einstellungen, Hintergrund „Ultron läuft“ ein. Dann reicht sein Name, auch in anderen Apps. Sag ihn, warte kurz und stell dann deine Frage.', 'Ultron'],
  ['Schreiben lassen', 'In Samsung Notes oder in eine andere App: „Schreib hier: …“ nimmt das Feld, in dem du bist. Gesendet wird nie etwas. Klappt es nicht, kannst du den Text kopieren.', 'Schreib in Notes eine Einkaufsliste mit Milch, Eiern und Brot'],
  ['Meine Handschrift', `Schreib jedes Zeichen ein paar Mal mit dem S Pen. Danach schreibt Ultron Texte in deiner Schrift. Die Schriftproben bleiben auf dem ${DEVICE}.`, 'Schreib in meiner Handschrift: Liebe Oma, danke für das Geschenk!'],
  ['Bildschirm lesen', 'Ultron liest die App, die gerade vorne ist, nur wenn du danach fragst. Der Text geht an die KI. Dafür muss Pilot erlaubt sein. Bank-Apps und Passwörter liest er nie.', 'Was siehst du auf meinem Bildschirm?'],
  ['Tagebuch', `Bleibt nur auf dem ${DEVICE}, ohne Online-KI. Lesen, sichern und löschen: Einstellungen, Alltag und Extras.`, 'Tagebuch: Heute war ich im Schwimmbad'],
  ['Morgen und Abend', '„Morgenbriefing“ nennt Termine, Aufgaben, Wetter und Nachrichten. Der Abend-Check fragt dich kurz nach deinem Tag.', 'Abend-Check'],
  ['Kalender', 'Termine, Stundenplan und Fälliges an einem Ort. Du kannst Termine wiederholen, ändern und löschen, auch per Stimme. Ultron erinnert dich.', 'Trag jeden Montag um 18 Uhr Training ein'],
  ['Aufgaben', 'Was du ihm erzählst, setzt Ultron selbst auf die Liste, auf Wunsch mit Datum. „Hak Milch ab“ geht auch.', 'Ich muss bis Freitag das Referat fertig machen'],
  ['Schule', 'Melde dich einmal bei WebUntis an: Einstellungen, Alltag und Extras, Schule. Fällt etwas aus, bekommst du eine Benachrichtigung.', 'Was habe ich morgen in der Schule?'],
  ['Hausaufgaben', 'Tippe auf eine Hausaufgabe und mach Fotos von den Seiten. Ultron löst sie, auf Wunsch in deiner Handschrift, und legt sie in den Ordner des Fachs.', 'Zeig meine Hausaufgaben'],
  ['Lernplan', 'Verteilt das Lernen vor einer Klausur auf freie Zeiten in deinem Kalender.', 'Mach mir einen Lernplan für Mathe'],
  ['Lernzeit', '25 Minuten lernen, 5 Minuten Pause. Öffnest du dabei TikTok, erinnert dich Ultron. Dafür muss Pilot erlaubt sein.', 'Starte die Lernzeit'],
  ['Noten', 'Schnitt, Punkte und eine geschätzte Abi-Note.', 'Ich habe 11 Punkte in der Mathe-Klausur'],
  ['Tasche packen', 'Was morgen dran ist, was mit muss und was noch nicht gemacht ist. Steht auch im Abend-Check.', 'Was muss ich für morgen einpacken?'],
  ['Handy und Tablet', 'Beide auf demselben Stand: Einstellungen, Alltag und Extras, Geräte abgleichen.'],
  ['Stift-Kreis', 'Kreise in irgendeiner App etwas ein, dann lass es erklären, übersetzen oder ausrechnen. Nur dieser Ausschnitt geht an die KI. Dafür muss Pilot erlaubt sein.', 'Stift-Kreis'],
  ['Handschrift lesen', 'Schreib mit dem S Pen oder nimm ein Foto. Daraus wird Text, eine Aufgabe oder ein Termin.', 'Lies meine Handschrift'],
  ['Erinnern in Apps und an Orten', `Bei Apps muss Pilot erlaubt sein, bei Orten muss Ultron im Hintergrund laufen. Orte bleiben auf dem ${DEVICE}.`, 'Erinnere mich an die Hausaufgaben, wenn ich YouTube öffne'],
  ['Ladegerät-Modus', 'Uhr, Wetter, Termine und die Kugel als Vollbild. Auf Wunsch von selbst beim Laden.', 'Ladegerät-Modus'],
  ['Charakter', 'Gib ihm einen anderen Namen, einen anderen Ton oder eine andere Farbe. Einstellungen, Charakter.', 'Sei witziger'],
  ['Stimme ändern', 'Leiser, lauter, tiefer, höher, langsamer oder schneller.', 'Sprich etwas tiefer'],
  ['Aufhören', 'Danach wartet Ultron wieder auf seinen Namen. „Schalte dich aus“ beendet ihn ganz.', 'Ich brauche dich nicht mehr'],
  ['Etwas zeigen', 'Tippe auf die Kamera, halte sie auf eine Speisekarte, eine Pflanze oder eine Seite und frag.', 'Übersetze das'],
  ['Apps bedienen lassen', 'Tippe auf das Fadenkreuz und sag die Aufgabe. Pilot fragt vor dem Senden, Kaufen und Löschen. STOPP hält ihn an.', 'Öffne den Rechner und rechne 5 plus 4'],
  ['Merken', `Ultron merkt sich, was du ihm sagst, auf dem ${DEVICE}.`, 'Merk dir, dass ich auf Ebene 3 parke'],
  ['Privat', `Fängt dein Satz mit „privat“ oder „Tagebuch“ an, antwortet nur Gemma auf dem ${DEVICE}. Mit dem Schloss über dem Chat gilt das für den ganzen Chat.`, 'Privat: Wie schlafe ich besser ein?'],
  ['Aussehen wechseln', 'Tippe oben auf die Figur.'],
];

const WEB_HELP = ['Sprechen', 'Etwas zeigen']; // the rest needs the Android app

type Props = {
  page: SettingsPage;
  onPage: (p: SettingsPage | null) => void;
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  onHand: () => void; // the page with your handwriting
  onExtra: (id: PageId) => void; // the diary, your tasks …
  onTry: () => void; // hear the voice
  onReset: () => void;
  onLook: (look: Settings['look'], orb: Settings['orb']) => void;
  accents: Record<Settings['accent'], { label: string; c: string }>;
  pcVoices: readonly (readonly [id: string, name: string])[];
  phoneVoices: SpeechSynthesisVoice[];
  live: Live | null; // the background service; null: not there
  onLive: (l: Live | null) => void;
  refreshLive: () => Promise<Live | null>;
  link: PhoneLink;
  linked: boolean; // the PC answers right now
  onLink: (l: PhoneLink) => void;
  onSave: (l: PhoneLink) => void;
  onScan: () => void;
  onForget: () => void;
  adhd: boolean | null; // null: kept on the PC, which isn't there
  onAdhd: (on: boolean) => void;
};

export function PhoneSettings(p: Props) {
  const { page, onPage: go, settings: s, update, link } = p;
  const web = onWebPhone(); // the PC has the AI and its keys
  const gemma = useGemma();
  const title = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLElement>(null);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    title.current?.focus({ preventScroll: true }); // a screen reader says where you are
  }, [page]);

  const clouds = cloudNames(link);
  const male = s.kokoroVoice[1] === 'm';
  const voiceName = !p.linked || s.engine !== 'browser' ? (male ? 'Männlich' : 'Weiblich') : 'Stimme des Tablets';

  return (
    <aside ref={body} className="jv-drawer ps" role="dialog" aria-modal="true" aria-labelledby="ps-title">
      <style>{SETUP_CSS + CSS}</style>
      <header className="ps-head">
        <button className="ph-ico" onClick={() => go(pageBefore(page))} aria-label={page === 'menu' ? 'Einstellungen schließen' : 'Zurück'}><ArrowLeft size={24} /></button>
        <h2 id="ps-title" ref={title} tabIndex={-1}>{TITLES[page]}</h2>
      </header>
      <div className="ps-page" key={page}>
        {page === 'menu' && (
          <>
            <Card>
              {!web && <Row icon={KeyRound} name="KI und Schlüssel" now={clouds.join(', ') || (gemma?.state === 'ready' ? `Gemma auf dem ${DEVICE}` : 'Kostenlosen Schlüssel hinzufügen')} onClick={() => go('ai')} />}
              {!web && <Row icon={Crosshair} name="Pilot" now="Welche KI ihn steuern darf" onClick={() => go('pilot')} />}
              {!web && <Row icon={Ear} name="Hintergrund" now={p.live?.on ? (p.live.wordOn && p.live.word ? 'Ultron läuft und hört auf seinen Namen' : 'Ultron läuft') : 'Aus. Ultron auch in anderen Apps benutzen'} onClick={() => go('live')} />}
              <Row icon={Monitor} name="Dein PC" now={!web && link.standalone ? 'Nicht benutzt' : p.linked ? 'Verbunden' : (web || link.address) && link.key ? 'Antwortet nicht' : 'Nicht verbunden'} onClick={() => go('pc')} />
            </Card>
            <Card>
              {!web && <Row icon={Drama} name="Charakter" now={`${nameOf(s)}, ${TONES[s.tone].name}`} onClick={() => go('who')} />}
              <Row icon={AudioLines} name="Stimme und Sprache" now={`${voiceName}, ${LANGS[s.lang]}`} onClick={() => go('voice')} />
              <Row icon={MessageSquareText} name="Gespräch" now={`${s.replyStyle === 'short' ? 'Kurze' : 'Ausführliche'} Antworten${s.callMe ? `, nennt dich ${s.callMe}` : ''}`} onClick={() => go('talk')} />
              <Row icon={Palette} name="Aussehen" now={`${LOOKS.find(([l]) => l === lookOf(s))?.[1]}, ${p.accents[s.accent].label}`} onClick={() => go('look')} />
              {!web && <Row icon={PenLine} name="Meine Handschrift" now="Texte in deiner eigenen Schrift" onClick={p.onHand} />}
              {!web && <Row icon={Sparkles} name="Alltag und Extras" now="Kalender, Aufgaben, Schule, Noten, Tagebuch und mehr" onClick={() => go('extras')} />}
            </Card>
            <Card>
              <Row icon={CircleHelp} name="Info und Hilfe" now={web ? 'Was du sagen kannst, Datenschutz' : `Version ${APP_VERSION}`} onClick={() => go('about')} />
            </Card>
          </>
        )}

        {page === 'ai' && (
          <>
            <div className="pu ps-pu"><KeyStep link={link} onSave={p.onSave} /></div>
            <Card>
              <Row name={`Gemma auf dem ${DEVICE}`} now={gemma?.state === 'ready' ? 'Bereit, geht ohne Internet' : 'Privat und kostenlos, ohne Schlüssel. 2,5 GB'} onClick={() => go('gemma')} />
              <Row name="Andere KI" now={link.cloudKey ? 'Schlüssel da' : 'Jeder Dienst mit OpenAI-Adresse'} onClick={() => go('other')} />
            </Card>
            <Card>
              <Switch name="Online-KIs dürfen Gemerktes sehen" now="Aus: Fragen zu dem, was ich mir merken soll, beantwortet nur Gemma" on={link.shareMemory} onFlip={(on) => p.onSave({ ...link, shareMemory: on })} />
            </Card>
          </>
        )}
        {page === 'gemma' && <div className="pu ps-pu"><GemmaStep link={link} gemma={gemma} onSave={p.onSave} /></div>}
        {page === 'pilot' && <PilotTest link={link} />}
        {page === 'live' && <BackgroundSettings live={p.live} onLive={p.onLive} refresh={p.refreshLive} settings={s} update={update} />}
        {page === 'other' && <OtherAi link={link} onChange={p.onLink} onSave={p.onSave} />}

        {page === 'pc' && (
          <>
            {web ? (
              <WebLinkSettings link={link} linked={p.linked} onChange={p.onLink} onSave={p.onSave} onForget={p.onForget} />
            ) : (
              <PhoneLinkSettings link={link} linked={p.linked} onChange={p.onLink} onSave={p.onSave} onScan={p.onScan} onForget={p.onForget} />
            )}
            {p.linked && (
              <label>
                Dein PC antwortet mit
                <select value={s.model} onChange={(e) => update({ model: e.target.value as Settings['model'] })}>
                  <option value="ultron-free">Online-KI zuerst (schnell, kostenlos)</option>
                  <option value="qwen3.5:2b">Nur seiner eigenen KI (privat, langsamer)</option>
                </select>
              </label>
            )}
          </>
        )}

        {page === 'voice' && (
          <>
            {!web && <EarsStep />}
            <label>
              Sprache, die du sprichst
              <select value={s.lang} onChange={(e) => update({ lang: e.target.value as Settings['lang'] })}>
                {(Object.keys(LANGS) as Settings['lang'][]).map((l) => <option key={l} value={l}>{LANGS[l]}</option>)}
              </select>
            </label>
            {p.linked && (
              <label>
                Stimme kommt von
                <select value={s.engine} onChange={(e) => update({ engine: e.target.value as Settings['engine'] })}>
                  <option value="ultron">Ultron (tief, metallisch, Englisch)</option>
                  <option value="browser">{DEVICE} (sofort)</option>
                  <option value="kokoro">Kokoro (dein PC, etwa 3 s je Satz)</option>
                </select>
              </label>
            )}
            {!p.linked && !web ? (
              <Pick name="Stimme" now={male ? 'bm_george' : 'bf_emma'} from={[['bm_george', 'Männlich'], ['bf_emma', 'Weiblich']]} onPick={(v) => update({ kokoroVoice: v, voiceName: '' })} />
            ) : s.engine === 'browser' ? (
              <label>
                Stimme
                <select value={s.browserVoice} onChange={(e) => update({ browserVoice: e.target.value })}>
                  <option value="">Automatisch</option>
                  {p.phoneVoices.filter((v) => v.lang.slice(0, 2).toLowerCase() === s.lang.slice(0, 2)).map((v) => <option key={v.name} value={v.name}>{v.name} · {v.lang}</option>)}
                </select>
              </label>
            ) : (
              <label>
                Stimme
                <select value={s.kokoroVoice} onChange={(e) => update({ kokoroVoice: e.target.value })}>
                  {p.pcVoices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
            )}
            <label>
              <span>Sprechtempo <output>{s.rate.toFixed(2)}×</output></span>
              <input type="range" min="0.7" max="1.5" step="0.05" value={s.rate} onChange={(e) => update({ rate: Number(e.target.value) })} />
            </label>
            {!web && !p.linked && (
              <>
                <label>
                  <span>Tonhöhe <output>{s.pitch < 0.98 ? 'tiefer' : s.pitch > 1.02 ? 'höher' : 'normal'}</output></span>
                  <input type="range" min="0.6" max="1.4" step="0.05" value={s.pitch} onChange={(e) => update({ pitch: Number(e.target.value) })} />
                </label>
                <label>
                  <span>Lautstärke der Stimme <output>{Math.round(s.volume * 100)} %</output></span>
                  <input type="range" min="0.1" max="1" step="0.05" value={s.volume} onChange={(e) => update({ volume: Number(e.target.value) })} />
                </label>
                <button className="jv-reset" onClick={p.onTry}>Probe hören</button>
                <p className="jv-hint">Du kannst es auch sagen: „Sprich leiser“, „Sprich tiefer“ oder „Sprich normal“.</p>
                <Card>
                  <Switch name={`Nur auf dem ${DEVICE} zuhören`} now="Kein Ton geht an Google. Mit eigenen Ohren ist das immer so" on={s.earsOffline} onFlip={(on) => update({ earsOffline: on })} />
                </Card>
              </>
            )}
            <Card>
              <Switch name="Erst auf „Ultron“ hören" now="Nach einer Antwort kannst du 30 Sekunden lang ohne das Wort weiterreden" on={s.wakeWord} onFlip={(on) => update({ wakeWord: on })} />
            </Card>
          </>
        )}

        {page === 'talk' && (
          <>
            {!web && <Pick name="Nachdenken" now={s.mind} from={[['auto', 'Automatisch'], ['fast', 'Schnell'], ['smart', 'Gründlich']]} onPick={(v) => update({ mind: v })} />}
            {!web && <p className="jv-hint">{s.mind === 'auto' ? 'Kurze Fragen beantworte ich schnell. Bei schweren Fragen denke ich länger nach und nehme die klügsten KIs.' : s.mind === 'fast' ? 'Immer die schnellsten KIs, auch bei schweren Fragen.' : 'Immer die klügsten KIs. Das dauert länger, und ihr Gratis-Limit ist schneller erreicht.'}</p>}
            <Pick name="Antworten" now={s.replyStyle} from={[['short', 'Kurz'], ['detailed', 'Ausführlich']]} onPick={(v) => update({ replyStyle: v })} />
            <label>
              Ultron nennt dich
              <input value={s.callMe} onChange={(e) => update({ callMe: e.target.value })} placeholder="Dein Name" />
            </label>
            {p.adhd !== null && (
              <Card>
                <Switch name="ADHS-Modus" now="Kurze Antworten, ein Schritt nach dem anderen. Gespeichert auf dem PC" on={p.adhd} onFlip={p.onAdhd} />
              </Card>
            )}
          </>
        )}

        {page === 'who' && <CharacterSettings settings={s} update={update} accents={p.accents} onTry={p.onTry} />}
        {page === 'look' && (
          <>
            <fieldset>
              <legend>So sieht Ultron beim Öffnen aus</legend>
              <Card>
                {LOOKS.filter(([l]) => !web || l !== 'humanoid').map(([l, name, about]) => (
                  <label key={l} className="ps-row">
                    <span><b>{name}</b><small>{about}</small></span>
                    <input type="radio" name="look" checked={lookOf(s) === l} onChange={() => p.onLook(l === 'humanoid' ? 'humanoid' : 'orb', l === 'humanoid' ? s.orb : l)} />
                  </label>
                ))}
              </Card>
            </fieldset>
            {!web && <p className="jv-hint">Oben im Bild kannst du es zwischendurch wechseln.</p>}
            <Colours s={s} accents={p.accents} update={update} />
          </>
        )}

        {page === 'extras' && <ExtrasSettings onExtra={p.onExtra} />}
        {page === 'about' && (
          <>
            <Card>
              {!web && <Row name="Was ist neu" now="Was sich in jeder Version geändert hat" onClick={() => go('notes')} />}
              {!web && <Row name="Tempo" now="Wie lange die letzten Antworten gedauert haben" onClick={() => go('pace')} />}
              <Row name="Was du sagen kannst" now="Beispiele für alles, was Ultron kann" onClick={() => go('help')} />
            </Card>
            <Links from={[['releases', 'Neue Version holen', `Du hast ${APP_VERSION}. Öffnet deine Download-Seite`], ['privacy', 'Datenschutz', `Was das ${DEVICE} verlässt und wohin es geht`], ['star', 'Quellcode', 'Mein Ultron auf GitHub'], ['original', 'Originalprojekt', 'Open Ultron von Nitish und anderen']]} />
            <h3>Danke an</h3>
            <Links from={[['instagram', 'Nitish, von ihm stammt Ultron', '@mrashwathama auf Instagram'], ...(web ? [] : [['credits', 'Offene Projekte', 'Worauf Pilot aufbaut'] as ['credits', string, string]])]} />
            <Reset onReset={p.onReset} />
          </>
        )}
        {page === 'pace' && <Paces />}
        {page === 'help' && (
          <Card>
            {HELP.filter(([name]) => !web || WEB_HELP.includes(name)).map(([name, text, say]) => (
              <div key={name} className="ps-text">
                <b>{name}</b>
                <p>{text}</p>
                {say && <q>{say}</q>}
              </div>
            ))}
          </Card>
        )}
        {page === 'notes' && (
          <>
            {NOTES.map((n) => (
              <section key={n.version} aria-labelledby={`v${n.version}`}>
                <h3 id={`v${n.version}`}>Version {n.version}{n.version === APP_VERSION && <small>Diese hast du</small>}</h3>
                <Card><Changes notes={n} /></Card>
              </section>
            ))}
          </>
        )}
      </div>
    </aside>
  );
}

/** Once after an update: what the new version brings. */
export function WhatsNew({ notes, onClose }: { notes: Notes; onClose: () => void }) {
  return (
    <div className="ph-scrim up-over" onClick={onClose}>
      <style>{CSS}</style>
      <section className="ph-sheet ps-new" role="dialog" aria-modal="true" aria-labelledby="ps-new" onClick={(e) => e.stopPropagation()}>
        <h2 id="ps-new">Neu in {notes.version}</h2>
        <div className="ps-scroll" tabIndex={0} role="group" aria-label="Änderungen"><Changes notes={notes} /></div>
        <button className="ph-start" autoFocus onClick={onClose}>Alles klar</button>
      </section>
    </div>
  );
}

const Changes = ({ notes }: { notes: Notes }) => notes.items.map(([name, text]) => <div key={name} className="ps-text"><b>{name}</b><p>{text}</p></div>);
export const Card = ({ children }: { children: ReactNode }) => <div className="ps-card">{children}</div>;

export function Row({ icon: Icon, name, now, out, onClick }: { icon?: LucideIcon; name: string; now: string; out?: boolean; onClick: () => void }) {
  return (
    <button className="ps-row" onClick={onClick}>
      {Icon && <Icon size={24} strokeWidth={1.75} aria-hidden />}
      <span><b>{name}</b><small>{now}</small></span>
      {out ? <ExternalLink size={18} aria-hidden /> : <ChevronRight size={20} aria-hidden />}
    </button>
  );
}

export function Switch({ name, now, on, onFlip }: { name: string; now: string; on: boolean; onFlip: (on: boolean) => void }) {
  return (
    <label className="ps-row">
      <span><b>{name}</b><small>{now}</small></span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onFlip(e.target.checked)} />
    </label>
  );
}

export function Colours({ s, accents, update }: { s: Settings; accents: Props['accents']; update: Props['update'] }) {
  return (
    <fieldset>
      <legend>Farbe <output>{accents[s.accent].label}</output></legend>
      <div className="jv-swatches">
        {(Object.keys(accents) as Settings['accent'][]).map((k) => (
          <button key={k} className={s.accent === k ? 'on' : ''} style={{ '--sw': accents[k].c } as CSSProperties} onClick={() => update({ accent: k })} aria-label={accents[k].label} aria-pressed={s.accent === k} />
        ))}
      </div>
    </fieldset>
  );
}

/** One of two: both are in sight, one tap. */
export function Pick<T extends string>({ name, now, from, onPick }: { name: string; now: T; from: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="ps-pick">
      <span>{name}</span>
      <div className="ph-tabs pl-mode" role="group" aria-label={name}>
        {from.map(([v, label]) => <button key={v} aria-pressed={now === v} onClick={() => onPick(v)}>{label}</button>)}
      </div>
    </div>
  );
}

function Links({ from }: { from: [page: Parameters<typeof openKeyPage>[0], name: string, now: string][] }) {
  const [note, setNote] = useState('');
  return (
    <>
      <Card>
        {from.map(([page, name, now]) => <Row key={page} out name={name} now={now} onClick={() => (setNote(''), void openKeyPage(page).catch((e) => setNote(errorText(e))))} />)}
      </Card>
      {note && <p className="jv-hint" role="alert">{note}</p>}
    </>
  );
}

function Paces() {
  const [list] = useState(() => paces().reverse());
  return (
    <>
      <p className="jv-hint">Hier stehen nur Zeiten, keine Wörter. Hängt Ultron einmal, mach ein Bildschirmfoto von dieser Seite.</p>
      <Card>
        {list.length ? list.map((x) => <div key={x.at} className="ps-text"><b>{new Date(x.at).toLocaleTimeString('de-DE')}</b><p>{paceLine(x)}</p></div>) : <div className="ps-text"><p>Noch keine Antworten gemessen.</p></div>}
      </Card>
    </>
  );
}

function Reset({ onReset }: { onReset: () => void }) {
  const [step, setStep] = useState<'' | 'ask' | 'done'>('');
  if (step !== 'ask')
    return (
      <>
        <button className="jv-reset" onClick={() => setStep('ask')}>Einstellungen zurücksetzen</button>
        {step && <p className="jv-hint" role="status">Fertig. Alles ist wieder wie am Anfang.</p>}
      </>
    );
  return (
    <div className="ps-ask" role="alertdialog" aria-label="Einstellungen zurücksetzen?">
      <p>Stimme, Sprache, Gespräch, Aussehen und Farbe sind dann wieder wie am Anfang. Deine Schlüssel, Chats und Gemerktes bleiben.</p>
      <button className="jv-reset jv-go" onClick={() => (onReset(), setStep('done'))}>Ja, zurücksetzen</button>
      <button className="jv-reset" autoFocus onClick={() => setStep('')}>Abbrechen</button>
    </div>
  );
}

/** Which AI may drive Pilot. One that isn't known to do it well first has to pass a test with made-up screens. */
function PilotTest({ link }: { link: PhoneLink }) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const drivers = pilotRoutes(link);
  const run = async (r: ReturnType<typeof candidates>[number]) => {
    setBusy(r.id);
    let note: string;
    try {
      const { right, of } = await testPilot(r, new AbortController().signal);
      note = right === of ? 'Bestanden. Diese KI darf Pilot jetzt steuern.' : `Nicht bestanden: ${right} von ${of} richtig. Sie darf Pilot nicht steuern.`;
    } catch (e) {
      note = why(r.name, e);
    }
    setNotes((n) => ({ ...n, [r.id]: note }));
    setBusy('');
  };
  return (
    <>
      <p className="jv-hint">Pilot tippt in anderen Apps für dich. Das dürfen nur KIs, die es zuverlässig können. Gemma auf dem {DEVICE} kann es nicht.</p>
      <Card>
        {drivers.length ? (
          [...new Set(drivers.map((r) => r.name))].map((name) => <div key={name} className="ps-text"><b>{name}</b><p>Darf Pilot steuern</p></div>)
        ) : (
          <div className="ps-text"><b>Noch keine KI</b><p>Füge einen Schlüssel von Google, NVIDIA oder OpenRouter hinzu.</p></div>
        )}
      </Card>
      {candidates(link).map((r) => (
        <Card key={r.id}>
          <div className="ps-text">
            <b>{r.name}</b>
            <p role="status">{busy === r.id ? 'Der Test läuft …' : notes[r.id] ?? (isProven(r.id) ? 'Test bestanden, darf Pilot steuern' : `Noch nicht getestet. Der Test braucht 4 Anfragen und tippt nichts auf deinem ${DEVICE} an.`)}</p>
            <button className="jv-reset" disabled={!!busy} onClick={() => void run(r)}>{isProven(r.id) ? 'Noch einmal testen' : 'Jetzt testen'}</button>
          </div>
        </Card>
      ))}
    </>
  );
}

const CSS = `
.jv-phone .jv-drawer.ps{position:fixed;inset:0;z-index:10;display:block;color-scheme:dark;padding-top:0;animation:ps-in .22s cubic-bezier(.2,.8,.2,1)}
.ps-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:8px;max-width:640px;margin:0 auto;padding:max(env(safe-area-inset-top),36px) 0 14px;background:#0d0404}
.ps-head .ph-ico{flex:none;margin-left:-10px}
.jv-phone .ps-head h2{flex:1;min-width:0;line-height:1.15;outline:none;overflow-wrap:anywhere}
.ps-page{display:flex;flex-direction:column;gap:22px;max-width:640px;margin:0 auto;padding-top:6px;animation:ps-in .22s cubic-bezier(.2,.8,.2,1)}
@keyframes ps-in{from{opacity:0;transform:translateX(24px)}}
.ps-card{overflow:hidden;border:1px solid var(--edge);border-radius:24px;background:#1d0b0b}
.ps-card>*+*{border-top:1px solid var(--edge)}
.jv-phone .jv-drawer .ps-row{display:flex;flex-direction:row;align-items:center;gap:18px;width:100%;min-height:72px;padding:12px 18px;border-width:0;background:none;color:var(--text);text-align:left;font:400 16px/1.35 "Geist Variable",sans-serif}
.ps-card>.ps-row+.ps-row{border-top:1px solid var(--edge)!important}
.ps-row:active{background:rgba(255,255,255,.07)}
.ps-row:focus-visible{outline-offset:-3px}
.ps-row>svg{flex:none;color:var(--muted)}.ps-row>svg:first-child{color:color-mix(in srgb,var(--acc) 62%,#fff)}
.ps-row span{flex:1;min-width:0}.ps b,.ps-new b{font-weight:500}.ps-row b{display:block;font-size:17px}
.ps small{display:block;margin-top:2px;font-size:14px;line-height:1.4;color:var(--muted);overflow-wrap:anywhere}
.ps legend output{float:none;margin-left:10px;font-size:15px;font-weight:400;color:var(--muted)}
.ps-pick{display:flex;flex-direction:column;gap:8px;font-size:15px;color:var(--muted)}
.ps-pick .ph-tabs button,.ps .pl-mode button{min-width:0;padding-inline:8px;overflow-wrap:anywhere}
.ps input[type=radio]{flex:none;width:24px;height:24px;margin:0;accent-color:var(--acc)}
.ps-text{padding:16px 18px;font-size:16px;line-height:1.45}.ps-text b{font-size:17px}
.ps-text .jv-reset{width:100%;margin-top:12px}.ps-text p{margin:4px 0 0;color:var(--muted);text-wrap:pretty}.ps-text q{display:block;margin-top:8px;color:var(--text)}
.ps h3{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px;margin:0 0 10px;font:500 18px/1.3 "Geist Variable",sans-serif;color:var(--text)}
.ps h3 small{margin:0}
.ps form,.ps-ask{display:flex;flex-direction:column;gap:14px}.ps-ask p{margin:0;font-size:16px;line-height:1.45;color:var(--text)}
.ps .jv-hint{margin:0}.ps .jv-reset{flex:none}
.jv-phone .jv-drawer .pu.ps-pu{position:static;padding:0;overflow:visible;background:none}
.jv-phone .ps-new{height:auto;max-height:86dvh;padding:28px 0 max(env(safe-area-inset-bottom),20px)}
.ps-new h2{margin:0;padding:0 24px 8px;font:400 26px/1.2 "Geist Variable",sans-serif;letter-spacing:-.02em}
.ps-scroll{flex:1;min-height:0;overflow-y:auto;padding:0 6px;margin-bottom:14px}.ps-scroll>*+*{border-top:1px solid var(--edge)}
.ps-new .ph-start{flex:none}
/* narrow phones, big text: the colours wrap */
.jv-phone .ps .jv-swatches{flex-wrap:wrap;justify-content:flex-start;gap:12px}
@media (prefers-reduced-motion:reduce){.jv-phone .jv-drawer.ps,.ps-page{animation:none}}
`;
