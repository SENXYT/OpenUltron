import type { PageProps } from './ExtraPage';

export default function TasksPage({ onClose }: PageProps) {
  return <button onClick={onClose}>Zurück</button>;
}
