import type { PageProps } from './ExtraPage';

export default function ReadPage({ onClose }: PageProps) {
  return <button onClick={onClose}>Zurück</button>;
}
