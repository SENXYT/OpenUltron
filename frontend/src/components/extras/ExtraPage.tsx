/** The pages of the extras, each over the whole window. A page closes with onClose, also by Android's back. */
import { lazy, Suspense } from 'react';
import { useBack } from '../PhoneHud';
import type { Ctx, PageId } from '../../lib/extras/types';
import type { HudPhase } from '../../lib/orbStates';

export type PageProps = { arg: string; onClose: () => void; ai: Ctx['ai']; gemma: Ctx['gemma']; show: Ctx['show']; ask: (said: string) => void; talk: Talk }; // ask: as if you had said it
/** The orb, for a page that covers it. */
export type Talk = { phase: HudPhase; tap: () => void; heard: string; words: string; accent: string }; // words: the answer
const PAGES = {
  diary: lazy(() => import('./DiaryPage')),
  tasks: lazy(() => import('./TasksPage')),
  read: lazy(() => import('./ReadPage')),
  reminders: lazy(() => import('./RemindersPage')),
  grades: lazy(() => import('./GradesPage')),
  focus: lazy(() => import('./FocusPage')),
  sync: lazy(() => import('./SyncPage')),
  dock: lazy(() => import('./DockPage')),
  calendar: lazy(() => import('./CalendarPage')),
  school: lazy(() => import('./SchoolPage')),
} satisfies Record<PageId, unknown>;

export function ExtraPage({ id, ...props }: PageProps & { id: PageId }) {
  const Page = PAGES[id];
  useBack(true, props.onClose);
  return (
    <Suspense fallback={null}>
      <Page {...props} />
    </Suspense>
  );
}
