/** Photos for school: from the camera or from the gallery, with a small picture of each. */
import { useEffect, useRef, type ChangeEvent } from 'react';
import { Camera, ImagePlus, X } from 'lucide-react';
import { ALLOW_CAMERA } from '../../lib/phone';
import { dropShots } from '../../lib/school/filing';
import { shrink } from '../../lib/school/files';

export const MOST_PHOTOS = 20;
export type Shown = { id: string; name: string; url: string }; // url: '' while it is being fetched

export function Photos({ list, busy, first, onAdd, onDrop, onNote }: { list: Shown[]; busy: boolean; first?: boolean; onAdd: (photos: { name: string; file: Blob }[]) => Promise<void>; onDrop: (id: string) => void; onNote: (note: string) => void }) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const note = useRef(onNote);
  note.current = onNote;
  useEffect(() => {
    const el = camera.current!;
    const none = () => note.current(`Es ist kein Foto gekommen. Ging die Kamera nicht auf? ${ALLOW_CAMERA()} Du kannst auch Bilder auswählen.`);
    el.addEventListener('cancel', none);
    return () => el.removeEventListener('cancel', none);
  }, []);
  const take = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (!files.length) return;
    onNote('');
    const room = Math.max(0, MOST_PHOTOS - list.length);
    const good: { name: string; file: Blob }[] = [];
    let bad = 0;
    for (const f of files.slice(0, room)) await shrink(f).then((file) => good.push({ name: f.name.slice(0, 80), file }), () => bad++);
    dropShots();
    if (good.length) await onAdd(good);
    if (files.length > room) onNote(`Mehr als ${MOST_PHOTOS} Fotos gehen nicht. Die übrigen habe ich weggelassen.`);
    else if (bad) onNote(bad === 1 ? 'Ein Bild konnte ich nicht öffnen.' : `${bad} Bilder konnte ich nicht öffnen.`);
  };
  return (
    <div className="xh-photos">
      <style>{CSS}</style>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void take(e)} />
      <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={(e) => void take(e)} />
      {list.length > 0 && (
        <ul>
          {list.map((p, i) => (
            <li key={p.id}>
              {p.url ? <img src={p.url} alt={`Foto ${i + 1}`} /> : <div />}
              <button className="xp-ico" disabled={busy} onClick={() => onDrop(p.id)} aria-label={`Foto ${i + 1} entfernen`}><X size={20} /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="xp-line">
        <button className={first && !list.length ? 'xp-btn go' : 'xp-btn'} disabled={busy} onClick={() => camera.current?.click()}><Camera size={20} aria-hidden />{list.length ? 'Noch ein Foto' : 'Foto machen'}</button>
        <button className="xp-btn" disabled={busy} onClick={() => gallery.current?.click()}><ImagePlus size={20} aria-hidden />Bilder auswählen</button>
      </div>
    </div>
  );
}

const CSS = `
.xh-photos{display:flex;flex-direction:column;gap:12px}
.xh-photos ul{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px}
.xh-photos li{position:relative;aspect-ratio:3/4;border:1px solid var(--e);border-radius:16px;overflow:hidden;background:var(--c)}
.xh-photos img{display:block;width:100%;height:100%;object-fit:cover}
.xh-photos li .xp-ico{position:absolute;top:4px;right:4px;background:rgba(14,4,4,.78)}
`;
