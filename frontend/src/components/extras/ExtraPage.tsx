/** The pages of the extras, each over the whole window. A page closes with onClose, also by Android's back. */
import { lazy, Suspense, useRef } from 'react';
import { useBack } from '../PhoneHud';
import type { Ctx, PageId } from '../../lib/extras/types';
import type { HudPhase } from '../../lib/orbStates';

export type PageProps = { arg: string; onClose: () => void; ai: Ctx['ai']; gemma: Ctx['gemma']; show: Ctx['show']; ask: (said: string) => void; talk: Talk; back: { current: (() => void) | null } }; // ask: as if you had said it. back: what Android's back does instead of closing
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
  homework: lazy(() => import('./HomeworkPage')),
  board: lazy(() => import('./BoardPage')),
} satisfies Record<PageId, unknown>;

export function ExtraPage({ id, ...props }: Omit<PageProps, 'back'> & { id: PageId }) {
  const Page = PAGES[id];
  const back = useRef<(() => void) | null>(null);
  useBack(true, () => (back.current ?? props.onClose)());
  return (
    <Suspense fallback={null}>
      <Page {...props} back={back} />
    </Suspense>
  );
}
