/** Settings, "Alltag und Extras": the pages of the extras, and what each lets you choose (their own files). */
import { BellRing, BookHeart, BookOpenCheck, CalendarDays, Clock, ListTodo, Presentation, ScanText } from 'lucide-react';
import type { PageId } from '../../lib/extras/types';
import { Card, Row } from '../PhoneSettings';
import { BriefSettings } from './BriefSettings';
import { CalendarSettings } from './CalendarSettings';
import { CircleSettings } from './CircleSettings';
import { DockSettings } from './DockSettings';

export function ExtrasSettings({ onExtra }: { onExtra: (id: PageId) => void }) {
  return (
    <>
      <Card>
        <Row icon={BookHeart} name="Tagebuch" now="Nur auf dem Tablet. Lesen, sichern, löschen" onClick={() => onExtra('diary')} />
        <Row icon={CalendarDays} name="Kalender" now="Termine, Stundenplan und Fälliges" onClick={() => onExtra('calendar')} />
        <Row icon={ListTodo} name="Aufgaben" now="Deine Liste zum Abhaken" onClick={() => onExtra('tasks')} />
        <Row icon={BookOpenCheck} name="Hausaufgaben" now="Lösung zum Vergleichen, auch in deiner Schrift" onClick={() => onExtra('homework')} />
        <Row icon={Presentation} name="Tafelfoto" now="Aus dem Foto wird eine Notiz im Ordner des Faches" onClick={() => onExtra('board')} />
        <Row icon={ScanText} name="Handschrift lesen" now="Schreib mit dem Stift, Ultron macht Text daraus" onClick={() => onExtra('read')} />
        <Row icon={BellRing} name="Erinnerungen" now="Wenn du eine App öffnest oder an einem Ort bist" onClick={() => onExtra('reminders')} />
        <Row icon={Clock} name="Ladegerät-Modus" now="Uhr, Wetter und Termine als Vollbild" onClick={() => onExtra('dock')} />
      </Card>
      <BriefSettings />
      <CalendarSettings />
      <CircleSettings />
      <DockSettings />
    </>
  );
}
