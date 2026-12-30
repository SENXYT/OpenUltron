import type { PageProps } from './ExtraPage';

export default function DiaryPage({ onClose }: PageProps) {
  return <button onClick={onClose}>Zurück</button>;
}
