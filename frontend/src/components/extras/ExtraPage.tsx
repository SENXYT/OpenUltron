/** The pages of the extras, each over the whole window. A page closes with onClose, also by Android's back. */
import { lazy, Suspense } from 'react';
import { useBack } from '../PhoneHud';
import type { Ctx, PageId } from '../../lib/extras/types';

export type PageProps = { arg: string; onClose: () => void; ai: Ctx['ai']; gemma: Ctx['gemma']; show: Ctx['show']; ask: (said: string) => void }; // ask: as if you had said it
const PAGES = {
  diary: lazy(() => import('./DiaryPage')),
  tasks: lazy(() => import('./TasksPage')),
  read: lazy(() => import('./ReadPage')),
  reminders: lazy(() => import('./RemindersPage')),
  dock: lazy(() => import('./DockPage')),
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
