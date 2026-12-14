import { LockKeyhole } from 'lucide-react';
import { useT } from '../../../contexts/LanguageContext';
import { useSpaceScope } from '../useSpaceScope';
import { canViewSpaceContent } from '../../../lib/spaceViewPermissions';

export default function SpaceContentGate({ area, children }) {
  const { workspace } = useSpaceScope();
  const { t } = useT();

  if (canViewSpaceContent(workspace, area)) return children;

  return (
    <section className="mx-auto flex min-h-56 max-w-xl flex-col items-center justify-center rounded-2xl border border-ink-200 bg-white p-8 text-center dark:border-ink-800 dark:bg-ink-900">
      <span className="mb-3 grid size-11 place-items-center rounded-full bg-ink-100 text-ink-500 dark:bg-ink-800 dark:text-ink-300">
        <LockKeyhole className="size-5" aria-hidden="true" />
      </span>
      <p className="text-sm font-medium text-ink-600 dark:text-ink-300">{t('invites.view.denied')}</p>
    </section>
  );
}
