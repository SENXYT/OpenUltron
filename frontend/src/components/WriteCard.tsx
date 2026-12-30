import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { copyText } from '../lib/write';

/** The text Ultron could not write for you, or not check: yours to copy. */
export function WriteCard({ text, seen, onClose }: { text: string; seen?: string; onClose: () => void }) {
  const [said, setSaid] = useState('');
  useEffect(() => setSaid(''), [text]);
  const copy = () => void copyText(text).then((ok) => setSaid(ok ? 'Kopiert' : 'Kopieren ging nicht. Halte den Finger auf den Text und kopiere ihn selbst.'));
  return (
    <div className="ph-scrim ph-over" onClick={onClose}>
      <section className="ph-sheet ph-pilot" role="dialog" aria-modal="true" aria-labelledby="ph-write" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2 id="ph-write">Dein Text</h2>
        </header>
        <div className="ph-body">
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text', WebkitUserSelect: 'text' }}>{text}</p>
          {seen && <p className="ph-note">Diese Knöpfe zeigt mir Notes: {seen}. Mach davon bitte ein Foto, damit Claude mir das Schreiben hier beibringen kann.</p>}
          <p className="ph-note" role="status" hidden={!said}>{said}</p>
        </div>
        <div className="ph-give">
          <button onClick={copy} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>{said === 'Kopiert' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />} Kopieren</button>
          <button onClick={onClose}>Schließen</button>
        </div>
      </section>
    </div>
  );
}
