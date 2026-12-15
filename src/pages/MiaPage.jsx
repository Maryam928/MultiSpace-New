import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Layers } from 'lucide-react';
import EmptyState from '../components/ui/EmptyState';
import PageHeader from '../components/ui/PageHeader';
import { Select } from '../components/ui/FormControls';
import MiaChat from '../features/mia/MiaChat';
import { MIA_ALL_SPACES } from '../services/mia.service';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useT } from '../contexts/LanguageContext';
import { workspaceChoiceLabel } from '../lib/workspaceLabels';

const LAST_SPACE_KEY = 'ms-mia-space';

/**
 * /app/mia — MIA from the sidebar / Dashboard. The person picks one space or
 * "All spaces" (remembered for next time). `?space=all` or `?space=<id>` in the
 * URL wins, so a link can open a specific mode.
 */
export default function MiaPage() {
  const { workspaces } = useWorkspaces();
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const [spaceId, setSpaceId] = useState(() => {
    const fromUrl = params.get('space');
    if (fromUrl) return fromUrl;
    try { return localStorage.getItem(LAST_SPACE_KEY) || MIA_ALL_SPACES; } catch { return MIA_ALL_SPACES; }
  });

  // A link to /app/mia?space=… while already on this page still switches the mode.
  const urlSpace = params.get('space');
  useEffect(() => {
    if (urlSpace) setSpaceId(urlSpace);
  }, [urlSpace]);

  // A pseudo space: MiaChat sends id "all" and the server reads every space the user can open.
  const allSpaces = useMemo(
    () => ({ id: MIA_ALL_SPACES, name: t('mia.allSpaces'), type: 'all', description: null }),
    [t],
  );
  const selected = spaceId === MIA_ALL_SPACES
    ? allSpaces
    : workspaces.find((w) => w.id === spaceId) || allSpaces;

  useEffect(() => {
    if (!workspaces.length) return;
    try { localStorage.setItem(LAST_SPACE_KEY, selected.id); } catch { /* storage unavailable */ }
  }, [selected.id, workspaces.length]);

  function choose(id) {
    setSpaceId(id);
    if (params.get('space')) setParams({}, { replace: true });
  }

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        eyebrow={t('mia.page.eyebrow')}
        title={t('nav.mia')}
        description={t('mia.page.description')}
        actions={workspaces.length > 0 && (
          <label className="flex items-center gap-2 text-xs font-medium text-ink-600 dark:text-ink-400">
            <span className="hidden sm:inline">{t('mia.context.using')}</span>
            <Select
              aria-label={t('mia.context.using')}
              value={selected.id}
              onChange={(e) => choose(e.target.value)}
              options={[
                { value: MIA_ALL_SPACES, label: t('mia.allSpaces') },
                ...workspaces.map((w) => ({ value: w.id, label: workspaceChoiceLabel(w, t('invites.shared')) })),
              ]}
              className="w-auto! min-w-44"
            />
          </label>
        )}
      />
      {workspaces.length > 0 ? (
        <MiaChat key={selected.id} workspace={selected} belowHeader />
      ) : (
        <EmptyState
          icon={Layers}
          title={t('nav.spaces.empty')}
          description={t('mia.page.noSpaces')}
          action={<Link to="/app/spaces" className="text-sm font-semibold text-brand-600 dark:text-brand-300">{t('nav.spaces.create')}</Link>}
        />
      )}
    </div>
  );
}
