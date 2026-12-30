import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Dices, Download, NotebookPen, PenLine, Plus, RotateCcw, Share2, Trash2, Undo2 } from 'lucide-react';
import { ink, outline } from '../lib/hand/ink';
import { makeFont, PAGE, plain, write, type Paper, type Written } from '../lib/hand/layout';
import { ALL, GROUPS, hintOf, MOST, nameOf, tooSmall, WANTED, type Samples, type Variant } from '../lib/hand/model';
import { drawPage, makePdf, makePng, type Sheet } from '../lib/hand/page';
import { base64, saveFile, shareFiles, type Out } from '../lib/hand/share';
import { deleteSamples, loadSamples, saveSample } from '../lib/hand/store';
import { Guides, WritingField } from '../lib/hand/WritingField';
import { useDialogFocus } from '../lib/useDialogFocus';
import { useBack } from './PhoneHud';

/**
 * "Meine Handschrift": you write every character a few times, then any text comes out in your writing.
 * The samples stay in this app on the tablet. No AI and no network is involved anywhere in here.
 */
type Settings = { paper: Paper; ink: Ink; hue: number; size: number; pen: number; lively: number; cursive: boolean; as: 'pdf' | 'png'; words: number; letters: number; slant: number; lines: number };
type Ink = 'blue' | 'black' | 'red' | 'green' | 'own';
const INKS: Record<Exclude<Ink, 'own'>, [name: string, color: string]> = { blue: ['Blau', '#1c3f94'], black: ['Schwarz', '#1b1b1d'], red: ['Rot', '#bf2418'], green: ['Grün', '#1d6b3c'] };
const PAPERS: [Paper, string][] = [['blank', 'Leer'], ['lined', 'Liniert'], ['squared', 'Kariert']];
const DEFAULTS: Settings = { paper: 'lined', ink: 'blue', hue: 285, size: 10, pen: 0.5, lively: 0.5, cursive: false, as: 'pdf', words: 1, letters: 1, slant: 0, lines: 1 };
type Spacing = 'tight' | 'normal' | 'wide';
const SPACINGS: Record<Spacing, [name: string, factor: number]> = { tight: ['Eng', 0.85], normal: ['Normal', 1], wide: ['Weit', 1.4] };
const width = (n: number) => (n < 0.95 ? 'eng' : n > 1.05 ? 'weit' : 'normal');
const KEY = 'ultron.hand';
const LONGEST = 10_000; // characters
const MOST_PAGES = 30;

export function readSettings(raw: string | null): Settings {
  let s: Partial<Settings>;
  try {
    s = (JSON.parse(raw ?? '{}') as Partial<Settings> | null) ?? {};
  } catch {
    s = {};
  }
  const num = (n: unknown, lo: number, hi: number, or: number) => (typeof n === 'number' && n >= lo && n <= hi ? n : or);
  return {
    paper: PAPERS.some(([p]) => p === s.paper) ? s.paper! : DEFAULTS.paper,
    ink: s.ink === 'own' || Object.keys(INKS).includes(s.ink as string) ? s.ink! : DEFAULTS.ink,
    hue: num(s.hue, 0, 359, DEFAULTS.hue),
    size: num(s.size, 7, 18, DEFAULTS.size),
    pen: num(s.pen, 0.2, 1.2, DEFAULTS.pen),
    lively: num(s.lively, 0, 1, DEFAULTS.lively),
    cursive: s.cursive === true,
    as: s.as === 'png' ? 'png' : 'pdf',
    words: num(s.words, 0.6, 1.4, DEFAULTS.words),
    letters: num(s.letters, 0.4, 1.6, DEFAULTS.letters),
    slant: num(s.slant, -0.3, 0.3, DEFAULTS.slant),
    lines: num(s.lines, 0.85, 1.4, DEFAULTS.lines),
  };
}
/** Dark enough to read on white, whatever the hue. */
export function hueColor(h: number): string {
  const part = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (0.34 - 0.24 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${part(0)}${part(8)}${part(4)}`;
}

let before = ''; // the text a spoken one took the place of
let draft = ''; // your text is still there when you close this page and come back

export function Handwriting({ onClose, text }: { onClose: () => void; text?: string }) {
  const [samples, setSamples] = useState<Samples | null>(null);
  const [words, setWords] = useState(() => {
    const said = plain(text ?? '').trim().slice(0, LONGEST);
    if (!said) return draft;
    if (draft.trim() && draft !== said) before = draft;
    return said;
  });
  const [old, setOld] = useState(() => (before !== words ? before : ''));
  const [tab, setTab] = useState<'text' | 'chars'>('chars');
  const [round, setRound] = useState<{ chars: string[]; at: number } | null>(null); // the characters you are writing now
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState('');
  const [broken, setBroken] = useState<string[]>([]);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), [!round]); // a screen reader says where you are
  const box = useDialogFocus<HTMLElement>(true);
  const body = useRef<HTMLDivElement>(null);
  draft = words;

  const load = () =>
    void loadSamples()
      .then((r) => {
        setSamples(r.samples);
        setBroken(r.broken);
        setProblem('');
        if (Object.keys(r.samples).length) setTab('text');
      })
      .catch(() => setProblem('Ich komme gerade nicht an deine Schriftproben. Ist der Speicher voll?'));
  useEffect(load, []);
  useEffect(() => void body.current?.scrollTo(0, 0), [tab, !round]);

  const back = () => (asking ? setAsking(false) : round ? setRound(null) : onClose());
  const goBack = useRef(back);
  goBack.current = back;
  useBack(true, back);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); // the HUD behind this page stays as it is
      const el = document.activeElement;
      if (el instanceof HTMLTextAreaElement) el.blur();
      else goBack.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const newest = useRef(new Map<string, Variant[]>());
  const unsaved = useRef(new Map<string, Variant[]>()); // the tablet refused them
  const save = (char: string, variants: Variant[]) => {
    setSamples((s) => {
      const { [char]: _, ...rest } = s ?? {};
      return variants.length ? { ...rest, [char]: variants } : rest;
    });
    setBroken((b) => b.filter((c) => c !== char));
    newest.current.set(char, variants);
    unsaved.current.delete(char);
    const keep = (c: string, v: Variant[]) =>
      saveSample(c, v).then(
        () => (unsaved.current.get(c) === v && unsaved.current.delete(c), true),
        () => (newest.current.get(c) === v && unsaved.current.set(c, v), false),
      );
    void keep(char, variants)
      .then((ok) => (ok ? Promise.all([...unsaved.current].map(([c, v]) => keep(c, v))) : [])) // there is room again
      .then(() => setProblem(unsaved.current.size ? `Noch nicht gespeichert: ${[...unsaved.current.keys()].join(' ')}. Ist der Speicher voll? Mach Platz und lass diese Seite offen. Beim nächsten Zeichen versuche ich es noch mal.` : ''));
  };
  const wipe = () =>
    void deleteSamples().then(
      () => (unsaved.current.clear(), newest.current.clear(), setSamples({}), setBroken([]), setAsking(false), setProblem('')),
      () => (setAsking(false), setProblem('Das Löschen hat nicht geklappt. Deine Schriftproben sind noch da.')),
    );

  const written = samples ? ALL.filter((c) => samples[c]) : [];
  return (
    <section ref={box} className="hw" role="dialog" aria-modal="true" aria-labelledby="hw-title" tabIndex={-1}>
      <style>{CSS}</style>
      <header>
        <button className="hw-ico" onClick={back} aria-label={round ? 'Zurück zur Übersicht' : 'Meine Handschrift schließen'}><ArrowLeft size={24} /></button>
        <h2 id="hw-title" ref={title} tabIndex={-1}>{round ? 'Zeichen schreiben' : 'Meine Handschrift'}</h2>
        {!round && samples && (
          <div className="hw-tabs" role="group" aria-label="Bereich">
            <button aria-pressed={tab === 'text'} onClick={() => (setAsking(false), setTab('text'))}>Text</button>
            <button aria-pressed={tab === 'chars'} onClick={() => setTab('chars')}>Zeichen</button>
          </div>
        )}
      </header>
      {problem && <p className="hw-note bad" role="alert">{problem}{!samples && <button className="hw-btn" onClick={load}>Noch mal versuchen</button>}</p>}
      {broken.length > 0 && !round && <p className="hw-note bad" role="status">Ein paar Schriftproben waren beschädigt. Schreib diese Zeichen bitte neu: {broken.join(' ')}</p>}
      {samples && round ? (
        <WriteChars key={round.chars.join('')} {...round} samples={samples} onSave={save} onDone={() => setRound(null)} />
      ) : samples && tab === 'text' ? (
        <WriteText old={old} onOld={() => (setWords(old), (before = ''), setOld(''))} samples={samples} words={words} onWords={setWords} none={!written.length} onWrite={(chars) => setRound({ chars, at: 0 })} onChars={() => setTab('chars')} />
      ) : samples ? (
        <div className="hw-body" ref={body}>
          <Chars samples={samples} written={written.length} onOpen={(chars, at) => setRound({ chars, at })} />
          {written.length > 0 && (
            asking ? (
              <div className="hw-ask" role="alertdialog" aria-label="Alle Schriftproben löschen?">
                <p>Alle deine Schriftproben werden vom Tablet gelöscht. Das kannst du nicht rückgängig machen. Gespeicherte Bilder und PDFs bleiben.</p>
                <button className="hw-btn go" onClick={wipe}>Ja, alle löschen</button>
                <button className="hw-btn" autoFocus onClick={() => setAsking(false)}>Abbrechen</button>
              </div>
            ) : (
              <button className="hw-btn hw-wipe" onClick={() => setAsking(true)}><Trash2 size={20} aria-hidden />Alle Schriftproben löschen</button>
            )
          )}
        </div>
      ) : (
        !problem && <p className="hw-note" role="status">Ich hole deine Schriftproben …</p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- all characters
function Chars({ samples, written, onOpen }: { samples: Samples; written: number; onOpen: (chars: string[], at: number) => void }) {
  const open = ALL.filter((c) => (samples[c]?.length ?? 0) < WANTED);
  const some = new Map<number, number>(); // how many characters have this many samples, but not all of them
  for (const c of open) if (samples[c]) some.set(samples[c].length, (some.get(samples[c].length) ?? 0) + 1);
  return (
    <>
      <p>Schreib jedes Zeichen {WANTED}-mal mit dem S Pen, so wie du immer schreibst. Danach schreibt Ultron jeden Text in deiner Schrift. Mit der Taste am Stift nimmst du einen Strich zurück.</p>
      {some.size > 0 && (
        <p className="hw-note">
          {[...some].sort(([a], [b]) => a - b).map(([n, chars]) => <span key={n}>{chars} Zeichen: {n} von {WANTED} geschrieben</span>)}
          <span>Du kannst sie schon benutzen. Beim Auffüllen bleibt alles stehen, es kommen nur leere Felder dazu.</span>
        </p>
      )}
      <div className="hw-start">
        <progress max={ALL.length} value={ALL.length - open.length} aria-label="Fertige Zeichen" />
        <span>{ALL.length - open.length} von {ALL.length} Zeichen fertig</span>
        {open.length > 0 && <button className="hw-btn go" onClick={() => onOpen(open, 0)}><PenLine size={20} aria-hidden />{some.size ? 'Fehlende Felder auffüllen' : written ? 'Weiter schreiben' : 'Loslegen'}</button>}
      </div>
      {GROUPS.map(([name, chars]) => (
        <section key={name} aria-label={name}>
          <h3>{name}</h3>
          <div className="hw-grid">{chars.map((c) => <Cell key={c} char={c} variants={samples[c]} onOpen={() => onOpen(ALL, ALL.indexOf(c))} />)}</div>
        </section>
      ))}
      <p className="hw-small">Deine Schriftproben bleiben nur auf diesem Tablet. Keine KI bekommt sie, und nichts davon geht ins Internet. Nicht für Unterschriften oder um andere zu täuschen.</p>
    </>
  );
}

const Cell = memo(
  function Cell({ char, variants, onOpen }: { char: string; variants?: Variant[]; onOpen: () => void }) {
    const n = variants?.length ?? 0;
    return (
      <button onClick={onOpen} aria-label={`${nameOf(char)}, ${n} von ${WANTED} geschrieben`} className={n >= WANTED ? 'full' : ''}>
        {variants ? <svg viewBox="0 0 100 100" aria-hidden><path d={pathOf(variants[0])} /></svg> : <b aria-hidden>{char}</b>}
        <i aria-hidden>{Array.from({ length: Math.max(WANTED, n) }, (_, i) => <u key={i} className={i < n ? 'on' : ''} />)}</i>
      </button>
    );
  },
  (a, b) => a.variants === b.variants,
);
const pathOf = (v: Variant) =>
  v.flatMap((s) => outline(ink(s), 0.05, 0.004)).map((p) => `M${p.map((n) => (n * 100).toFixed(1)).join(' ')}Z`).join('');

// ---------------------------------------------------------------- writing them
function WriteChars({ chars, at, samples, onSave, onDone }: { chars: string[]; at: number; samples: Samples; onSave: (c: string, v: Variant[]) => void; onDone: () => void }) {
  const [i, setI] = useState(at);
  const c = chars[i];
  const start = (char: string) => pad(samples[char] ?? []);
  const [fields, setFields] = useState<Variant[]>(() => start(c));
  const [active, setActive] = useState(-1); // the field you wrote in last
  const [ignored, setIgnored] = useState(false);
  const penOnly = useRef(false);
  const page = useRef<HTMLDivElement>(null);
  const good = (v: Variant) => v.length > 0 && !tooSmall(c, v);
  const count = fields.filter(good).length;

  const go = (to: number) => {
    if (to >= chars.length) return onDone();
    setI(to);
    setFields(start(chars[to]));
    setActive(-1);
    setIgnored(false);
    page.current?.scrollTo(0, 0);
  };
  const change = (n: number, v: Variant) => {
    const next = fields.map((f, j) => (j === n ? v : f));
    setFields(next);
    setActive(n);
    onSave(c, next.filter(good));
  };
  const undo = (n: number) => fields[n]?.length && change(n, fields[n].slice(0, -1));
  const now = fields[active]?.length ? active : -1;

  return (
    <>
      <div className="hw-body hw-write" ref={page}>
        <div className="hw-model">
          <div className="hw-square">
            <Guides />
            <svg viewBox="0 0 100 100" aria-hidden><text x="50" y="68" textAnchor="middle" fontSize={/[a-zäöüß]/.test(c) ? 53 : 64}>{c}</text></svg>
          </div>
          <div>
            <h3 aria-live="polite">{nameOf(c)}</h3>
            <p>{hintOf(c)}</p>
            <p>{count} von {WANTED} geschrieben</p>
          </div>
        </div>
        <div className="hw-fields">
          {fields.map((v, n) => (
            <div key={`${c}${n}`}>
              <div className="hw-square">
                <Guides />
                <WritingField value={v} name={`Feld ${n + 1} für ${nameOf(c)}, ${v.length ? 'beschrieben' : 'leer'}`} active={n === active} penOnly={penOnly} onStroke={(s) => (setIgnored(false), change(n, s))} onUndo={() => undo(n)} onIgnored={() => setIgnored(true)} />
                {v.length > 0 && !good(v) && <small>Zu klein, schreib es noch mal.</small>}
              </div>
              {/* its place is always there: the fields must not move while you write */}
              <button className="hw-ico" style={{ visibility: v.length ? 'visible' : 'hidden' }} onClick={() => change(n, [])} aria-label={`Feld ${n + 1} löschen`}><Trash2 size={20} /></button>
            </div>
          ))}
        </div>
        <p className="hw-small" role="status">{ignored ? 'Ich achte gerade nur auf den Stift, damit deine Hand nichts verwischt.' : 'Schreib so, wie du immer schreibst. Die Vorlage zeigt nur die Größe und die Lage.'}</p>
        <button className="hw-btn" disabled={fields.length >= MOST} onClick={() => setFields([...fields, []])}><Plus size={20} aria-hidden />Noch ein Feld</button>
      </div>
      <footer>
        <span className="hw-count">{i + 1} von {chars.length}</span>
        <button className="hw-btn" disabled={!i} onClick={() => go(i - 1)}><ArrowLeft size={20} aria-hidden />Zurück</button>
        <button className="hw-btn" disabled={now < 0} onClick={() => undo(now)}><Undo2 size={20} aria-hidden />Strich zurück</button>
        <button className="hw-btn" disabled={now < 0} onClick={() => change(now, [])}><RotateCcw size={20} aria-hidden />Noch mal</button>
        <button className={count >= WANTED ? 'hw-btn go' : 'hw-btn'} onClick={() => go(i + 1)}>{i + 1 === chars.length ? 'Fertig' : count ? 'Weiter' : 'Überspringen'}<ArrowRight size={20} aria-hidden /></button>
      </footer>
    </>
  );
}
const pad = (v: Variant[]) => [...v, ...Array.from({ length: Math.max(0, WANTED - v.length) }, () => [])];

// ---------------------------------------------------------------- a text in your writing
type TextProps = { samples: Samples; words: string; none: boolean; old: string; onOld: () => void; onWords: (t: string) => void; onWrite: (chars: string[]) => void; onChars: () => void };
function WriteText({ samples, words, none, old, onOld, onWords, onWrite, onChars }: TextProps) {
  const [s, setS] = useState(() => readSettings(localStorage.getItem(KEY)));
  const [seed, setSeed] = useState(1);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const set = (patch: Partial<Settings>) => {
    const next = { ...s, ...patch };
    setS(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch { /* full: only this time then */ }
  };

  const font = useMemo(() => makeFont(samples), [samples]);
  const [text, look] = useDeferredValue(useMemo(() => [words, s] as const, [words, s]));
  const { paper, size, pen, lively, cursive, words: apart, letters, slant, lines } = look;
  const out = useMemo(() => write(text, font, { paper, size, pen, lively, cursive, words: apart, letters, slant, lines, seed }), [text, font, paper, size, pen, lively, cursive, apart, letters, slant, lines, seed]);
  // on ruled paper the lines can't come closer than the printed ones allow
  const spacings = (Object.keys(SPACINGS) as Spacing[]).filter((k) => s.paper === 'blank' || k !== 'tight');
  const spacing: Spacing = s.lines > 1 ? 'wide' : s.lines < 1 && s.paper === 'blank' ? 'tight' : 'normal';
  const color = look.ink === 'own' ? hueColor(look.hue) : INKS[look.ink][1];
  const sheet = useMemo<Sheet>(() => ({ paper: look.paper, color, pen: look.pen }), [look.paper, color, look.pen]);
  useEffect(() => setNote(''), [out, sheet]); // it was about the text as it was
  const page = Math.min(at, out.pages.length - 1);
  const many = out.pages.length > MOST_PAGES;
  const ready = !busy && !many && !none && words.trim() !== '';

  const files = async function* (): AsyncGenerator<Out> {
    const name = `Handschrift ${stamp(new Date())}`;
    const step = (i: number) => setBusy(`Seite ${i + 1} von ${out.pages.length} …`);
    if (look.as === 'pdf') return yield { name: `${name}.pdf`, mime: 'application/pdf', data: await base64(new Blob([(await makePdf(out.pages, sheet, step)) as BlobPart])) };
    for (const [i, p] of out.pages.entries()) {
      step(i);
      yield { name: `${name}${out.pages.length > 1 ? ` Seite ${i + 1}` : ''}.png`, mime: 'image/png', data: await base64(await makePng(p, sheet)) };
    }
  };
  const run = async (act: () => Promise<string>) => {
    setNote('');
    setBusy('Einen Moment …');
    try {
      setNote(await act());
    } catch (e) {
      // SharePlugin.kt says in German what is wrong; anything else is ours
      setNote((!(e instanceof Error) && (e as { message?: string })?.message) || 'Das hat nicht geklappt. Versuch es noch einmal.');
    } finally {
      setBusy('');
    }
  };
  const save = () =>
    run(async () => {
      let where = '';
      let n = 0;
      for await (const f of files()) (({ where } = await saveFile(f)), n++);
      return `Gespeichert in ${where}${n > 1 ? `, ${n} Bilder` : ''}.`;
    });
  const share = (to: 'notes' | '') =>
    run(async () => {
      const all: Out[] = [];
      for await (const f of files()) all.push(f);
      const went = await shareFiles(all, to);
      return to === 'notes' && went.to === 'menu' ? 'Samsung Notes nimmt das hier nicht direkt an. Such dir im Teilen-Menü etwas aus.' : '';
    });

  return (
    <>
      <div className="hw-body hw-text">
        <div className="hw-words">
          <label>
            Dein Text
            <textarea value={words} maxLength={LONGEST} onChange={(e) => onWords(e.target.value)} placeholder={'Schreib hier deinen Text.\n\n- Mit Strichen\n- wird es eine Liste'} rows={7} />
          </label>
          {old && <button className="hw-btn" onClick={onOld}>Vorherigen Text zurückholen</button>}
          {words.length >= LONGEST && <p className="hw-note bad" role="status">Mehr als {LONGEST.toLocaleString('de')} Zeichen gehen nicht auf einmal. Der Rest fehlt hier.</p>}
          {none ? (
            <p className="hw-note bad">Du hast noch keine Zeichen geschrieben.<button className="hw-btn go" onClick={onChars}>Zeichen schreiben</button></p>
          ) : (
            words.trim() && <Lacking out={out} onWrite={onWrite} />
          )}
        </div>

        <div className="hw-preview">
          <Preview out={out} page={page} sheet={sheet} />
          <div className="hw-turn">
            {out.pages.length > 1 && (
              <>
                <button className="hw-ico" disabled={!page} onClick={() => setAt(page - 1)} aria-label="Seite davor"><ArrowLeft size={22} /></button>
                <span role="status">Seite {page + 1} von {out.pages.length}</span>
                <button className="hw-ico" disabled={page + 1 >= out.pages.length} onClick={() => setAt(page + 1)} aria-label="Nächste Seite"><ArrowRight size={22} /></button>
              </>
            )}
            <button className="hw-btn" onClick={() => setSeed((n) => n + 1)}><Dices size={20} aria-hidden />Neu würfeln</button>
          </div>
        </div>

        <div className="hw-look">
          <Tabs name="Papier" now={s.paper} from={PAPERS} onPick={(paper) => set({ paper })} />
          <div>
            <span>Stiftfarbe</span>
            <div className="hw-inks" role="group" aria-label="Stiftfarbe">
              {(Object.keys(INKS) as (keyof typeof INKS)[]).map((k) => <button key={k} aria-pressed={s.ink === k} aria-label={INKS[k][0]} style={{ background: INKS[k][1] }} onClick={() => set({ ink: k })} />)}
              <button aria-pressed={s.ink === 'own'} aria-label="Eigene Farbe" style={{ background: 'conic-gradient(from 90deg,#a22,#a80,#2a2,#0aa,#22a,#a2a,#a22)' }} onClick={() => set({ ink: 'own' })} />
            </div>
          </div>
          {s.ink === 'own' && <Slider name="Eigene Farbe" now={<i className="hw-dot" style={{ background: hueColor(s.hue) }} />} value={s.hue} min={0} max={359} step={1} onSlide={(hue) => set({ hue })} />}
          <Slider name="Stiftdicke" now={`${s.pen.toFixed(1).replace('.', ',')} mm`} value={s.pen} min={0.2} max={1.2} step={0.1} onSlide={(pen) => set({ pen })} />
          <Slider name="Schriftgröße" now={`${(s.size * 0.46).toFixed(1).replace('.', ',')} mm`} value={s.size} min={7} max={18} step={0.5} onSlide={(size) => set({ size })} />
          <Slider name="Wortabstand" now={width(s.words)} value={s.words} min={0.6} max={1.4} step={0.05} onSlide={(words) => set({ words })} />
          <Slider name="Buchstabenabstand" now={width(s.letters)} value={s.letters} min={0.4} max={1.6} step={0.1} onSlide={(letters) => set({ letters })} />
          <Tabs name="Zeilenabstand" now={spacing} from={spacings.map((k): [Spacing, string] => [k, SPACINGS[k][0]])} onPick={(k) => set({ lines: SPACINGS[k][1] })} />
          <Slider name="Neigung" now={s.slant < -0.02 ? 'nach links' : s.slant > 0.02 ? 'nach rechts' : 'gerade'} value={s.slant} min={-0.3} max={0.3} step={0.02} onSlide={(slant) => set({ slant })} />
          <Slider name="Lebendigkeit" now={s.lively < 0.2 ? 'ruhig' : s.lively < 0.7 ? 'normal' : 'wild'} value={s.lively} min={0} max={1} step={0.05} onSlide={(lively) => set({ lively })} />
          <label className="hw-switch">
            <span>Schreibschrift (Versuch)<small>Verbindet kleine Buchstaben, wo es passt. Das sieht noch nicht immer gut aus.</small></span>
            <input type="checkbox" role="switch" checked={s.cursive} onChange={(e) => set({ cursive: e.target.checked })} />
          </label>
          <p className="hw-small">Nicht für Unterschriften oder um andere zu täuschen.</p>
        </div>
      </div>
      <footer className="hw-out">
        <p role="status">{busy || (many ? `Das werden ${out.pages.length} Seiten. Mehr als ${MOST_PAGES} gehen nicht auf einmal, kürze den Text.` : note)}</p>
        <Tabs name="Speichern als" now={s.as} from={[['pdf', 'PDF'], ['png', 'Bild']]} onPick={(as) => set({ as })} bare />
        <button className="hw-btn" disabled={!ready} onClick={() => void save()}><Download size={20} aria-hidden />Speichern</button>
        <button className="hw-btn go" disabled={!ready} onClick={() => void share('notes')}><NotebookPen size={20} aria-hidden />Samsung Notes</button>
        <button className="hw-btn" disabled={!ready} onClick={() => void share('')}><Share2 size={20} aria-hidden />Teilen</button>
      </footer>
    </>
  );
}
const stamp = (d: Date) => {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`;
};

/** What the text needs and you haven't written yet. */
export function Lacking({ out, onWrite }: { out: Pick<Written, 'missing' | 'replaced' | 'unknown'>; onWrite: (chars: string[]) => void }) {
  const todo = [...out.missing, ...out.replaced.map(([c]) => c).filter((c) => ALL.includes(c))];
  return (
    <>
      {(todo.length > 0 || out.replaced.length > 0) && (
        <div className="hw-note" role="status">
          {out.missing.length > 0 && <p>Diese Zeichen fehlen noch: <b>{out.missing.join(' ')}</b>. Dort bleibt eine Lücke.</p>}
          {out.replaced.length > 0 && <p>Vorerst ersetzt: {out.replaced.map(([c, as], i) => <span key={c}>{i > 0 && ', '}<b>{c}</b> durch {as}</span>)}.</p>}
          {todo.length > 0 && <button className="hw-btn go" onClick={() => onWrite(todo)}><PenLine size={20} aria-hidden />{todo.length === 1 ? 'Zeichen schreiben' : `${todo.length} Zeichen schreiben`}</button>}
        </div>
      )}
      {out.unknown.length > 0 && <div className="hw-note" role="status"><p>Das kann ich nicht mit der Hand schreiben: <b>{out.unknown.join(' ')}</b>. Dort bleibt eine Lücke.</p></div>}
    </>
  );
}

function Preview({ out, page, sheet }: { out: Written; page: number; sheet: Sheet }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    watch.observe(canvas.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!width) return;
    const frame = requestAnimationFrame(() => {
      const c = canvas.current!;
      const px = Math.round(width * Math.min(2, devicePixelRatio || 1));
      if (c.width !== px) [c.width, c.height] = [px, Math.round((px * PAGE.h) / PAGE.w)];
      drawPage(c.getContext('2d')!, out.pages[page], sheet, px / PAGE.w, true);
    });
    return () => cancelAnimationFrame(frame);
  }, [out, page, sheet, width]);
  return <canvas ref={canvas} role="img" aria-label={`Vorschau, Seite ${page + 1}`} />;
}

function Tabs<T extends string>({ name, now, from, bare, onPick }: { name: string; now: T; from: [T, string][]; bare?: boolean; onPick: (v: T) => void }) {
  return (
    <div>
      {!bare && <span>{name}</span>}
      <div className="hw-tabs" role="group" aria-label={name}>{from.map(([v, label]) => <button key={v} aria-pressed={now === v} onClick={() => onPick(v)}>{label}</button>)}</div>
    </div>
  );
}

function Slider({ name, now, value, min, max, step, onSlide }: { name: string; now: ReactNode; value: number; min: number; max: number; step: number; onSlide: (n: number) => void }) {
  return (
    <label>
      <span>{name}<output>{now}</output></span>
      <input type="range" aria-label={name} min={min} max={max} step={step} value={value} onChange={(e) => onSlide(Number(e.target.value))} />
    </label>
  );
}

const CSS = `
.hw{--a:var(--acc,#ff2a1f);--t:#fff3f0;--m:#cdaea9;--e:rgba(255,255,255,.13);--c:#1d0b0b;position:fixed;inset:0;z-index:12;display:flex;flex-direction:column;background:#0d0404;color:var(--t);color-scheme:dark;font:400 16px/1.45 "Geist Variable",Roboto,sans-serif;-webkit-tap-highlight-color:transparent;outline:none}
.hw *{box-sizing:border-box}.hw p,.hw h2,.hw h3{margin:0}.hw svg{flex:none}
.hw header{flex:none;display:flex;align-items:center;gap:8px;padding:max(env(safe-area-inset-top),36px) 20px 12px 10px}
.hw h2{outline:none;flex:1;min-width:0;font:400 28px/1.15 "Geist Variable",sans-serif;letter-spacing:-.02em}
.hw h3{font:500 18px/1.3 "Geist Variable",sans-serif}
.hw button{color:var(--t);font:500 16px "Geist Variable",sans-serif;cursor:pointer}.hw button:active{opacity:.65}.hw button:disabled{opacity:.4;cursor:default}
.hw button:focus-visible,.hw input:focus-visible,.hw textarea:focus-visible{outline:2px solid var(--a);outline-offset:2px}
.hw-ico{flex:none;display:grid;place-items:center;width:48px;height:48px;padding:0;border:0;border-radius:50%;background:none}
.hw-btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:52px;padding:0 20px;border:1px solid var(--e);border-radius:26px;background:none}
.hw-btn.go{border-color:var(--a);background:color-mix(in srgb,var(--a) 26%,transparent)}
.hw-tabs{display:flex;padding:4px;border-radius:28px;background:rgba(255,255,255,.07)}
.hw-tabs button{flex:1;min-height:48px;padding:0 18px;border:0;border-radius:24px;background:none;color:var(--m);font-size:15px}
.hw-tabs button[aria-pressed=true]{background:var(--t);color:#1a0505}
.hw-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:20px;padding:6px 20px 24px}
.hw-body>*{flex:none;width:100%;max-width:1000px;margin-inline:auto!important}
.hw-small{font-size:15px;color:var(--m);text-wrap:pretty}
.hw-note{flex:none;display:flex;flex-direction:column;align-items:flex-start;gap:12px;padding:14px 18px;border:1px solid var(--e);border-radius:20px;background:var(--c);overflow-wrap:anywhere}
.hw>.hw-note{margin:0 20px 12px!important}.hw-note.bad{color:#ffb4a0}.hw b{font-weight:600}
.hw-start{display:flex;flex-wrap:wrap;align-items:center;gap:12px 18px}.hw-start progress{appearance:none;flex:1 1 100%;width:100%;height:8px;border:0;border-radius:4px;overflow:hidden;background:rgba(255,255,255,.12)}.hw progress::-webkit-progress-bar{background:none}.hw progress::-webkit-progress-value{background:var(--a)}.hw-start span{flex:1;color:var(--m)}
.hw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(72px,1fr));gap:8px;margin-top:10px}
.hw-grid button{position:relative;aspect-ratio:1;min-width:0;padding:0;border:1px solid var(--e);border-radius:16px;background:var(--c)}
.hw-grid svg{position:absolute;inset:0;width:100%;height:100%;padding:0 8% 12%;fill:var(--t)}
.hw-grid b{position:absolute;inset:0 0 14%;display:grid;place-items:center;font:300 26px "Geist Variable",sans-serif;color:var(--m);opacity:.75}
.hw-grid i{position:absolute;inset:auto 0 8px;display:flex;justify-content:center;gap:3px}
.hw-grid u{width:6px;height:6px;border-radius:50%;background:rgba(255,255,255,.18)}.hw-grid u.on{background:color-mix(in srgb,var(--a) 70%,#fff)}
.hw-grid .full{border-color:color-mix(in srgb,var(--a) 55%,transparent)}
.hw-wipe{color:#ffb4a0!important}.hw-ask{display:flex;flex-direction:column;gap:12px}
.hw-square{position:relative;aspect-ratio:1;border-radius:20px;overflow:hidden}
.hw-square>*{position:absolute}
.hw-guides{inset:0;width:100%;height:100%}.hw-guides line{stroke:#b3a7a0;stroke-width:.4;stroke-dasharray:1.6 1.6}.hw-guides .base{stroke:#d6483c;stroke-width:.7;stroke-dasharray:none}
.hw-field{inset:0;width:100%;height:100%;touch-action:none;border-radius:20px;user-select:none;-webkit-user-select:none}
.hw-field.on{box-shadow:inset 0 0 0 3px var(--a)}
.hw-fields{display:flex;flex-wrap:wrap;justify-content:center;gap:14px}
.hw-fields>div{flex:0 0 min(300px,44dvh,(100% - 28px)/3);display:flex;flex-direction:column;align-items:center}.hw-fields .hw-square{width:100%;background:#fbf7f1}
.hw-fields .hw-ico{color:var(--m)}.hw-fields small{left:0;right:0;bottom:8px;padding:0 8px;text-align:center;font-size:14px;color:#a3180d;pointer-events:none}
.hw-model{display:flex;align-items:center;justify-content:center;gap:24px}.hw-model .hw-square{flex:none;width:clamp(120px,22dvh,220px);background:var(--c);border:1px solid var(--e)}
.hw-model .hw-square svg{inset:0;width:100%;height:100%}.hw-model text{fill:var(--t);font-family:"Geist Variable",sans-serif}.hw-model .hw-guides line{opacity:.45}
.hw-model>div:last-child{flex:0 1 380px}.hw-model h3{font-size:26px;font-weight:400}.hw-model p{color:var(--m)}
.hw-write{gap:14px}.hw-write>:first-child{margin-top:auto}.hw-write>:last-child{margin-bottom:auto}.hw-write>.hw-small{min-height:3em;text-align:center;max-width:460px}.hw-write>.hw-btn{width:auto;align-self:center}
.hw footer{flex:none;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;padding:12px 20px max(env(safe-area-inset-bottom),20px);border-top:1px solid var(--e)}
.hw-count{margin-right:auto;color:var(--m)}
.hw-out p{flex:1 1 100%;text-align:center;color:var(--m)}.hw-out p:empty{display:none}
.hw label,.hw-look>div{display:flex;flex-direction:column;gap:8px;font-size:15px;color:var(--m)}
.hw label output{float:right;color:var(--t)}
.hw textarea{width:100%;padding:14px 18px;border:1px solid var(--e);border-radius:20px;background:var(--c);color:var(--t);font:400 17px/1.5 "Geist Variable",sans-serif;resize:vertical}
.hw textarea::placeholder{color:var(--m);opacity:.8}
.hw input[type=range]{width:100%;height:44px;margin:0;accent-color:var(--a)}
.hw-words,.hw-look{display:flex;flex-direction:column;gap:18px}
.hw-preview{display:flex;flex-direction:column;align-items:center;gap:12px}
.hw-preview canvas{display:block;width:100%;max-width:720px;aspect-ratio:210/297;border-radius:6px;background:#fff}
.hw-turn{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px;color:var(--m)}
.hw-inks{display:flex;gap:10px}.hw-inks button{width:48px;height:48px;padding:0;border:3px solid #0d0404;border-radius:50%;box-shadow:0 0 0 1px var(--e)}.hw-inks button[aria-pressed=true]{box-shadow:0 0 0 3px var(--t)}
.hw-dot{display:inline-block;width:20px;height:20px;border-radius:50%;box-shadow:0 0 0 1px var(--e);vertical-align:-4px}
.hw .hw-switch{flex-direction:row;align-items:center;gap:18px;min-height:56px;font-size:16px;color:var(--t)}.hw-switch span{flex:1}.hw small{display:block;font-size:14px;line-height:1.4;color:var(--m)}
.hw [role=switch]{appearance:none;flex:none;position:relative;width:56px;height:32px;margin:0;border-radius:16px;background:rgba(255,255,255,.16);transition:background .2s}
.hw [role=switch]::before{content:"";position:absolute;inset:-8px}
.hw [role=switch]::after{content:"";position:absolute;left:4px;top:4px;width:24px;height:24px;border-radius:50%;background:var(--t);transition:transform .2s}
.hw [role=switch]:checked{background:var(--a)}.hw [role=switch]:checked::after{transform:translateX(24px)}
/* sideways: the page stands beside the text */
@media (min-width:900px) and (min-aspect-ratio:5/4){
.hw-text{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);grid-template-rows:auto 1fr;gap:20px 28px}
.hw-body.hw-text>*{max-width:none}
.hw-preview{grid-area:1/2/3/3}.hw-look{grid-area:2/1}
.hw-count{margin-right:18px}
.hw-write>.hw-small{min-height:1.5em;max-width:none}
.hw-body.hw-write>.hw-fields{max-width:1400px}.hw-fields>div{flex-basis:min(260px,44dvh,(100% - 56px)/5)}
}
@media (max-width:519px){.hw-fields>div{flex-basis:calc((100% - 14px)/2)}}
/* two rows of fields have to fit under the model */
@media (max-height:1100px){.hw-write{gap:8px;padding-bottom:8px}.hw-fields{row-gap:4px}.hw-model .hw-square{width:clamp(110px,13dvh,220px)}}
@media (max-width:760px){.hw-count{flex:1 1 100%;text-align:center}.hw footer .hw-btn{padding:0 14px}}
@media (min-width:1000px){.hw-grid{grid-template-columns:repeat(13,1fr)}}
/* the keyboard is open, or a very flat split screen: everything scrolls */
@media (max-height:560px){.hw{overflow-y:auto}.hw-body{flex:none;overflow:visible}.hw header{padding-top:max(env(safe-area-inset-top),12px)}.hw-model .hw-square{width:120px}}
@media (prefers-reduced-motion:reduce){.hw *{transition:none!important}}
`;
