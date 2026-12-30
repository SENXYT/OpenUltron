/** A school text as pages, in your handwriting or typed: look at it, put it into the folder of the subject, or into Notes. */
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Dices, FolderCog, FolderDown, NotebookPen, PenLine } from 'lucide-react';
import { makeFont } from '../../lib/hand/layout';
import type { Samples } from '../../lib/hand/model';
import { forHand, layOut, loadSettings, MOST_PAGES, sheetOf } from '../../lib/hand/pages';
import { loadSamples } from '../../lib/hand/store';
import { fileAway, fileName, folderName, notesFolder, pickFolder, placeOf, setPlace, toNotes, usualFolder, whereTo } from '../../lib/school/filing';
import { paper } from '../../lib/school/paper';
import { Preview } from '../Handwriting';

type Props = {
  subject: string; title: string; text: string; kind: string; day: string; about: string; // about: for the name of the file
  photos?: () => Blob[]; // at the end of the PDF
  busy: boolean; onSaved: (where: string) => void; onHand: () => void; // onHand: to the page with your samples
};
const said = (e: unknown) => (!(e instanceof Error) && (e as { message?: string })?.message) || 'Das hat nicht geklappt. Versuch es noch einmal.'; // SharePlugin.kt says in German what is wrong

export function PaperOut({ subject, title, text, kind, day, about, photos, busy: wait, onSaved, onHand }: Props) {
  const [samples, setSamples] = useState<Samples | null>(null);
  const [hand, setHand] = useState(true);
  const [seed, setSeed] = useState(1);
  const [at, setAt] = useState(0);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [setting, setSetting] = useState(false);
  const [, look] = useState(0); // the folders changed
  const here = useRef(true);
  const stop = useRef<AbortController | null>(null);
  const filed = useRef(''); // what lies in the folder already
  useEffect(() => {
    here.current = true;
    void loadSamples().then((r) => here.current && setSamples(r.samples), () => here.current && setSamples({}));
    return () => { here.current = false; };
  }, []);
  useEffect(() => setNote(''), [text, subject]);

  const known = !!samples && Object.keys(samples).length > 0;
  const mine = hand && known;
  const settings = useMemo(loadSettings, [samples]);
  const sheet = useMemo(() => sheetOf(settings), [settings]);
  const font = useMemo(() => makeFont(samples ?? {}), [samples]);
  const words = useDeferredValue(title ? `${title}\n\n${text}` : text);
  const out = useMemo(() => (mine ? layOut(forHand(words), font, settings, seed) : null), [mine, words, font, settings, seed]);
  const page = Math.min(at, (out?.pages.length ?? 1) - 1);
  const tooLong = !!out && out.pages.length > MOST_PAGES;
  const gaps = out ? [...out.missing, ...out.unknown] : [];
  const off = wait || !!busy || !text.trim() || !subject.trim() || samples === null || tooLong;

  const make = () => paper(out && { pages: out.pages, sheet }, title, text, photos?.() ?? [], (i) => here.current && setBusy(`Seite ${i + 1} …`));
  const name = fileName(day, kind, about);
  const run = async (act: () => Promise<string>) => {
    setBusy('Einen Moment …');
    setNote('');
    let end: string;
    try {
      end = await act();
    } catch (e) {
      end = said(e);
    }
    if (here.current) (setBusy(''), setNote(end));
  };
  const put = async (pdf: Blob) => {
    const got = await fileAway(subject, name, pdf);
    onSaved(got.where);
    return got;
  };
  const save = () => run(async () => (await put(await make())).said);
  const notes = () =>
    run(async () => {
      const pdf = await make();
      // It may go wrong over there, so it lies in the folder first. The same pages only once.
      const same = JSON.stringify([subject, words, mine && [seed, settings]]);
      let also = '';
      if (filed.current.startsWith(same)) also = filed.current.slice(same.length);
      else
        try {
          also = (await put(pdf)).where;
          filed.current = same + also;
        } catch { /* an old Android: then only Notes */ }
      stop.current = new AbortController();
      setBusy('Ich gebe es an Samsung Notes weiter …');
      const end = await toNotes(subject, name, pdf, stop.current.signal).catch(said);
      stop.current = null;
      return `${end}${also ? ` Zur Sicherheit liegt die Datei auch hier: ${also}` : ''}`;
    });

  return (
    <section className="xo" aria-label="Als Seite">
      <style>{CSS}</style>
      <div className="xo-tabs" role="group" aria-label="Welche Schrift">
        <button aria-pressed={hand} onClick={() => setHand(true)}>Meine Schrift</button>
        <button aria-pressed={!hand} onClick={() => setHand(false)}>Computerschrift</button>
      </div>
      {hand && samples && !known && (
        <div className="xp-ask">
          <p>Ich kenne deine Schrift noch nicht. Schreib zuerst jedes Zeichen ein paar Mal mit dem Stift. Bis dahin nehme ich Computerschrift.</p>
          <div><button className="xp-btn" onClick={onHand}><PenLine size={20} aria-hidden />Zur Handschrift</button></div>
        </div>
      )}
      {out && (
        <div className="xo-page">
          <Preview out={out} page={page} sheet={sheet} />
          <div>
            {out.pages.length > 1 && (
              <>
                <button className="xp-ico" disabled={!page} onClick={() => setAt(page - 1)} aria-label="Seite davor"><ArrowLeft size={22} /></button>
                <span role="status">Seite {page + 1} von {out.pages.length}</span>
                <button className="xp-ico" disabled={page + 1 >= out.pages.length} onClick={() => setAt(page + 1)} aria-label="Nächste Seite"><ArrowRight size={22} /></button>
              </>
            )}
            <button className="xp-btn" onClick={() => setSeed(seed + 1)}><Dices size={20} aria-hidden />Neu würfeln</button>
          </div>
          {gaps.length > 0 && <p className="xp-small" role="status">Diese Zeichen hast du noch nicht geschrieben, dort bleibt eine Lücke: {gaps.join(' ')}</p>}
          {tooLong && <p role="status">Das werden {out.pages.length} Seiten. Mehr als {MOST_PAGES} gehen nicht auf einmal, kürze den Text.</p>}
          <p className="xp-small">Papier, Farbe und Größe stellst du unter „Meine Handschrift“ ein.</p>
        </div>
      )}
      {!subject.trim() && <p className="xp-small">Wähle zuerst ein Fach.</p>}
      <div className="xp-line">
        <button className="xp-btn go" disabled={off} onClick={() => void save()}><FolderDown size={20} aria-hidden />Ablegen in {subject.trim() ? folderName(subject) : '…'}</button>
        <button className="xp-btn" disabled={off} onClick={() => void notes()}><NotebookPen size={20} aria-hidden />In Samsung Notes ablegen (Versuch)</button>
      </div>
      {busy && <p role="status">{busy}{stop.current && <> <button className="xp-btn" onClick={() => stop.current?.abort()}>Stopp</button></>}</p>}
      {note && <p role="status" style={{ overflowWrap: 'anywhere' }}>{note}</p>}
      {subject.trim() && (
        <div className="xp-card">
          <button className="xo-where" aria-expanded={setting} onClick={() => setSetting(!setting)}>
            <FolderCog size={20} aria-hidden /><span>Ordner für {subject}<small>{whereTo(subject)}</small></span>
          </button>
          {setting && (
            <div className="xo-set">
              <div className="xp-line">
                <button className="xp-btn" onClick={() => void pickFolder(subject).then((ok) => ok && look((n) => n + 1), (e) => setNote(said(e)))}>Anderen Ordner wählen</button>
                {placeOf(subject).uri && <button className="xp-btn" onClick={() => void usualFolder(subject).then(() => look((n) => n + 1))}>Wieder der übliche</button>}
              </div>
              <label>Ordner in Samsung Notes
                <input key={subject} defaultValue={notesFolder(subject)} onChange={(e) => setPlace(subject, { notes: e.target.value })} maxLength={50} />
              </label>
              <p className="xp-small">Für Samsung Notes gibt es keinen offiziellen Weg in einen Ordner. Ultron übergibt die Datei, und Pilot versucht, sie dort in den Ordner zu verschieben. Dafür muss Pilot erlaubt sein.</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

const CSS = `
.xo{display:flex;flex-direction:column;gap:16px}
.xo-tabs{display:flex;padding:4px;border-radius:28px;background:rgba(255,255,255,.07)}
.xo-tabs button{flex:1;min-height:48px;padding:0 10px;border:0;border-radius:24px;background:none;color:var(--m)!important;font-size:15px!important}
.xo-tabs button[aria-pressed=true]{background:var(--t);color:#1a0505!important}
.xo-page{display:flex;flex-direction:column;gap:12px}
.xo-page canvas{display:block;width:100%;max-width:560px;margin-inline:auto;aspect-ratio:210/297;border-radius:6px;background:#fff}
.xo-page>div{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px;color:var(--m)}
.xo-where{display:flex;align-items:center;gap:14px;width:100%;min-height:60px;padding:8px 18px;border:0;background:none;text-align:left}
.xo-where span{flex:1;min-width:0;overflow-wrap:anywhere}.xo-where small{display:block;color:var(--m);font-size:14px;font-weight:400}
.xo-set{display:flex;flex-direction:column;gap:14px;padding:14px 18px}.xo-set label{display:flex;flex-direction:column;gap:8px;color:var(--m);font-size:15px}
`;
