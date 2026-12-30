import type { PageProps } from './ExtraPage';

export default function DockPage({ onClose }: PageProps) {
  return <button onClick={onClose}>Zurück</button>;
}
