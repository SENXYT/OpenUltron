/** Above a list with dates: why no reminder can come, and the way to change that. */
import { useEffect, useState } from 'react';
import { BellOff } from 'lucide-react';
import { allowNotes, mayNotify, plan } from '../../lib/extras/alerts';

export function MayNotify() {
  const [may, setMay] = useState(true);
  const [no, setNo] = useState(false);
  useEffect(() => {
    const look = () => void mayNotify().then(setMay);
    look();
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, []);
  if (may) return null;
  return (
    <div className="xp-ask">
      <p>Ultron darf noch keine Benachrichtigungen schicken. Ohne sie kann er dich nicht an Termine und Aufgaben erinnern.</p>
      {no && <p className="xp-small" role="alert">Android fragt nicht mehr. Erlaube es in den Android-Einstellungen unter Apps, Mein Ultron, Benachrichtigungen.</p>}
      <div><button className="xp-btn go" onClick={() => void allowNotes().then((ok) => (setMay(ok), setNo(!ok), plan()))}><BellOff size={20} aria-hidden />Erlauben</button></div>
    </div>
  );
}
