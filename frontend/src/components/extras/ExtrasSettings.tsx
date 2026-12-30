/** Settings, "Alltag und Extras": the pages of the extras, and what each lets you choose (their own files). */
import { DEVICE } from '../../lib/device';
import { BellRing, BookHeart, BookOpenCheck, CalendarDays, Clock, GraduationCap, ListTodo, Presentation, RefreshCw, ScanText, School, Timer } from 'lucide-react';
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
        <Row icon={BookHeart} name="Tagebuch" now={`Nur auf dem ${DEVICE}. Lesen, sichern, löschen`} onClick={() => onExtra('diary')} />
        <Row icon={CalendarDays} name="Kalender" now="Termine, Stundenplan und Fälliges" onClick={() => onExtra('calendar')} />
        <Row icon={ListTodo} name="Aufgaben" now="Deine Liste zum Abhaken" onClick={() => onExtra('tasks')} />
        <Row icon={School} name="Schule" now="Stundenplan, Hausaufgaben und Klausuren aus WebUntis" onClick={() => onExtra('school')} />
        <Row icon={BookOpenCheck} name="Hausaufgaben" now="Lösung zum Vergleichen, auch in deiner Schrift" onClick={() => onExtra('homework')} />
        <Row icon={Presentation} name="Tafelfoto" now="Aus dem Foto wird eine Notiz im Ordner des Faches" onClick={() => onExtra('board')} />
        <Row icon={GraduationCap} name="Noten" now="Schnitt, Punkte und eine Schätzung fürs Abi" onClick={() => onExtra('grades')} />
        <Row icon={Timer} name="Lernzeit" now="25 Minuten lernen, 5 Minuten Pause" onClick={() => onExtra('focus')} />
        <Row icon={ScanText} name="Handschrift lesen" now="Schreib mit dem Stift, Ultron macht Text daraus" onClick={() => onExtra('read')} />
        <Row icon={BellRing} name="Erinnerungen" now="Wenn du eine App öffnest oder an einem Ort bist" onClick={() => onExtra('reminders')} />
        <Row icon={RefreshCw} name="Geräte abgleichen" now="Handy und Tablet auf demselben Stand" onClick={() => onExtra('sync')} />
        <Row icon={Clock} name="Ladegerät-Modus" now="Uhr, Wetter und Termine als Vollbild" onClick={() => onExtra('dock')} />
      </Card>
      <BriefSettings />
      <CalendarSettings />
      <CircleSettings />
      <DockSettings />
    </>
  );
}
