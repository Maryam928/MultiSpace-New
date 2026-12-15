import { Copy, Upload } from 'lucide-react';
import Button from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import Spinner from '../../../components/ui/Spinner';

const UPDATE_TONES = { current: 'mint', accepted: 'mint', pending: 'peach', rejected: 'neutral' };

/**
 * Owner-only summary of Share Only copies: the latest published version and,
 * per recipient, only the invitation state and whether the latest update was
 * accepted. Never any recipient content or activity.
 */
export default function ShareOnlyDistribution({ distribution, loading, error, onPublish, canPublish = true, t }) {
  const publication = distribution?.publication || null;
  const recipients = distribution?.recipients || [];
  const published = Boolean(publication?.latest_release_no);

  return (
    <section className="rounded-2xl border border-ink-100 p-4 dark:border-ink-800">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-xs font-bold tracking-wide text-ink-400 uppercase">
          <Copy className="size-3.5" />
          {t('share.section.title')}
        </h3>
        <Button size="sm" variant="secondary" icon={Upload} onClick={onPublish} disabled={!canPublish}>
          {published ? t('share.section.publishUpdate') : t('share.publish.open')}
        </Button>
      </div>
      {!canPublish && (
        <p className="mb-2 text-xs text-ink-500 dark:text-ink-400">{t('share.section.inviteFirst')}</p>
      )}

      {loading && !distribution ? (
        <div className="flex items-center gap-2 text-sm text-ink-500"><Spinner className="size-4" />{t('invites.loading')}</div>
      ) : error ? (
        <p className="text-sm text-rose-600 dark:text-rose-300">{error}</p>
      ) : (
        <>
          <p className="text-sm text-ink-600 dark:text-ink-300">
            {published ? t('share.section.release', { n: publication.latest_release_no }) : t('share.section.none')}
          </p>
          {recipients.length === 0 ? (
            <p className="mt-2 text-xs text-ink-500 dark:text-ink-400">{t('share.section.noRecipients')}</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {recipients.map((row) => (
                <li key={row.invite_id} className="flex flex-wrap items-center gap-2 rounded-xl bg-ink-50 px-3 py-2 text-sm dark:bg-ink-800/60">
                  <span className="min-w-0 flex-1 truncate font-medium text-ink-900 dark:text-white">{row.name}</span>
                  <Badge tone={row.invite_status === 'accepted' ? 'brand' : 'neutral'}>
                    {t(row.invite_status === 'accepted' ? 'share.status.accepted' : 'share.status.pending')}
                  </Badge>
                  {row.update_status && (
                    <Badge tone={UPDATE_TONES[row.update_status] || 'neutral'}>{t(`share.update.${row.update_status}`)}</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-[11px] text-ink-500 dark:text-ink-400">{t('share.section.privacy')}</p>
        </>
      )}
    </section>
  );
}
