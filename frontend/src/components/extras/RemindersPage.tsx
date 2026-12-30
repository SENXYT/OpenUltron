import type { PageProps } from './ExtraPage';

export default function RemindersPage({ onClose }: PageProps) {
  return <button onClick={onClose}>Zurück</button>;
}
