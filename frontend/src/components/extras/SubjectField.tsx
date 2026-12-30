import { useState } from 'react';
import { subjectNames } from '../../lib/school/subjects';

/** One of your subjects, or any other you type. */
export function SubjectField({ value, onChange }: { value: string; onChange: (subject: string) => void }) {
  const names = subjectNames();
  const [free, setFree] = useState(!names.length || (!!value && !names.includes(value)));
  return (
    <>
      {names.length > 0 && (
        <select value={free ? '*' : value} onChange={(e) => (setFree(e.target.value === '*'), onChange(e.target.value === '*' ? '' : e.target.value))} aria-label="Fach">
          <option value="" disabled>Fach</option>
          {names.map((n) => <option key={n}>{n}</option>)}
          <option value="*">Anderes Fach …</option>
        </select>
      )}
      {free && <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="Fach" aria-label={names.length ? 'Name des Faches' : 'Fach'} maxLength={40} />}
    </>
  );
}
