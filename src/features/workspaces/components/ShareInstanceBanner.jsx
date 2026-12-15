import { useCallback, useEffect, useState } from 'react';
import { Copy, RefreshCw } from 'lucide-react';
import Button from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import { useT } from '../../../contexts/LanguageContext';
import { getShareInstance } from '../../../services/shareOnly.service';
import ShareUpdateReviewModal from './ShareUpdateReviewModal';

/**
 * Shown only to the owner of a Share Only copy. Names the original Space and
 * its owner (nothing else from the source) and offers published updates.
 * Renders nothing for ordinary Spaces or when Share Only is not set up.
 */
export default function ShareInstanceBanner({ workspaceId, onUpdated, frozen = false }) {
  const { t } = useT();
  const [instance, setInstance] = useState(null);
  const [reviewOpen, setReviewOpen] = useState(false);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    const { data, error } = await getShareInstance(workspaceId);
    // Not a copy, or the migration is not applied yet: show nothing.
    setInstance(error ? null : data);
  }, [workspaceId]);

  useEffect(() => {
    setInstance(null);
    load();
  }, [load]);

  if (!instance) return null;

  const updates = Array.isArray(instance.updates) ? instance.updates : [];
  const pending = updates.filter((u) => u.status === 'pending').length;

  return (
    <>
      <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-brand-200 bg-brand-50/70 p-4 text-sm sm:flex-row sm:items-center sm:justify-between dark:border-brand-500/30 dark:bg-brand-500/10">
        <div className="flex items-start gap-3">
          <Copy className="mt-0.5 size-5 shrink-0 text-brand-600 dark:text-brand-300" />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="brand">{t('share.instance.badge')}</Badge>
              <span className="text-ink-700 dark:text-ink-200">
                {t('share.instance.from', { space: instance.source_name, name: instance.owner_name || t('share.owner') })}
              </span>
            </div>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              {instance.source_available ? t('share.instance.private') : t('share.instance.sourceGone')}
            </p>
          </div>
        </div>
        {updates.length > 0 && (
          <Button
            size="sm"
            icon={RefreshCw}
            variant={pending > 0 ? 'primary' : 'secondary'}
            onClick={() => setReviewOpen(true)}
            disabled={frozen}
            title={frozen ? t('spacePrefs.frozenError') : undefined}
            className="shrink-0"
          >
            {pending > 0 ? t('share.instance.updates', { count: pending }) : t('share.instance.review')}
          </Button>
        )}
      </div>

      <ShareUpdateReviewModal
        open={reviewOpen && !frozen}
        workspaceId={workspaceId}
        updates={updates}
        onClose={() => setReviewOpen(false)}
        onChanged={async () => {
          await load();
          setReviewOpen(false);
          onUpdated?.();
        }}
      />
    </>
  );
}
