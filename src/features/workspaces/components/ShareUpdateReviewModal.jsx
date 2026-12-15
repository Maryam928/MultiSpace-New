import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, X } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import Alert from '../../../components/ui/Alert';
import Spinner from '../../../components/ui/Spinner';
import EmptyState from '../../../components/ui/EmptyState';
import { useToast } from '../../../contexts/ToastContext';
import { useT } from '../../../contexts/LanguageContext';
import {
  SHARE_DECISIONS,
  acceptShareUpdate,
  rejectShareUpdate,
  reviewShareUpdate,
} from '../../../services/shareOnly.service';

const CHANGE_TONES = {
  added: 'mint',
  updated: 'sky',
  conflict: 'peach',
  missing_locally: 'neutral',
  removed: 'rose',
  removed_modified: 'rose',
  already: 'neutral',
};

function decisionLabel(t, change, decision) {
  if (change === 'added' || change === 'missing_locally') {
    if (decision === 'apply') return t('share.review.decision.add');
    if (decision === 'keep') return t('share.review.decision.skip');
  }
  return t(`share.review.decision.${decision}`);
}

const COMPARE_FIELDS = ['title', 'name', 'file_name', 'content', 'description', 'priority', 'deadline', 'category'];

function short(value) {
  if (value === null || value === undefined || value === '') return '—';
  const text = String(value);
  return text.length > 140 ? `${text.slice(0, 140)}…` : text;
}

/**
 * Recipient-only review of published updates. Nothing is applied until
 * "Accept update"; locally edited items default to keeping the local version.
 */
export default function ShareUpdateReviewModal({ open, workspaceId, updates, onClose, onChanged }) {
  const { t } = useT();
  const { toast } = useToast();
  const [releaseId, setReleaseId] = useState(null);
  const [review, setReview] = useState(null);
  const [decisions, setDecisions] = useState({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    if (!open) {
      setReview(null);
      setReleaseId(null);
      setConfirmRemove(false);
      setError('');
      return;
    }
    if (!releaseId || !updates.some((u) => u.release_id === releaseId)) {
      const firstPending = updates.find((u) => u.status === 'pending') || updates[0];
      setReleaseId(firstPending?.release_id || null);
    }
  }, [open, updates, releaseId]);

  const load = useCallback(async () => {
    if (!open || !releaseId) return;
    setLoading(true);
    setError('');
    setConfirmRemove(false);
    const { data, error: apiErr } = await reviewShareUpdate(workspaceId, releaseId);
    setLoading(false);
    if (apiErr) {
      setReview(null);
      setError(apiErr.message || t('share.error.load'));
      return;
    }
    setReview(data);
    const defaults = {};
    for (const item of data?.items || []) {
      if (item.change !== 'already') defaults[item.resource_id] = item.default_decision;
    }
    setDecisions(defaults);
  }, [open, releaseId, workspaceId, t]);

  useEffect(() => { load(); }, [load]);

  const actionable = useMemo(() => (review?.items || []).filter((item) => item.change !== 'already'), [review]);
  const willRemove = actionable.some((item) => decisions[item.resource_id] === 'remove');
  const current = updates.find((u) => u.release_id === releaseId);

  async function accept() {
    if (willRemove && !confirmRemove) {
      setConfirmRemove(true);
      return;
    }
    setBusy('accept');
    setError('');
    const { error: apiErr } = await acceptShareUpdate(workspaceId, releaseId, decisions);
    setBusy('');
    if (apiErr) {
      setError(apiErr.message);
      return;
    }
    toast({ title: t('share.review.accepted'), type: 'success' });
    onChanged?.();
  }

  async function reject() {
    setBusy('reject');
    setError('');
    const { error: apiErr } = await rejectShareUpdate(workspaceId, releaseId);
    setBusy('');
    if (apiErr) {
      setError(apiErr.message);
      return;
    }
    toast({ title: t('share.review.rejected'), type: 'success' });
    onChanged?.();
  }

  const footer = review && current ? (
    confirmRemove ? (
      <>
        <Button variant="secondary" disabled={Boolean(busy)} onClick={() => setConfirmRemove(false)}>{t('common.cancel')}</Button>
        <Button variant="danger" loading={busy === 'accept'} onClick={accept}>{t('share.review.confirmRemoveAction')}</Button>
      </>
    ) : (
      <>
        {current.status === 'pending' && (
          <Button variant="secondary" icon={X} loading={busy === 'reject'} disabled={Boolean(busy)} onClick={reject}>
            {t('share.review.reject')}
          </Button>
        )}
        <Button icon={Check} loading={busy === 'accept'} disabled={Boolean(busy) || loading} onClick={accept}>
          {t('share.review.accept')}
        </Button>
      </>
    )
  ) : null;

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={t('share.review.title')}
      description={t('share.review.description')}
      size="lg"
      footer={footer}
    >
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}

        {updates.length === 0 ? (
          <EmptyState icon={Check} title={t('share.review.empty')} />
        ) : (
          <>
            {updates.length > 1 && (
              <div className="flex flex-wrap gap-2" role="tablist">
                {updates.map((u) => (
                  <button
                    key={u.release_id}
                    type="button"
                    role="tab"
                    aria-selected={u.release_id === releaseId}
                    disabled={Boolean(busy)}
                    onClick={() => setReleaseId(u.release_id)}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                      u.release_id === releaseId
                        ? 'border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-400 dark:bg-brand-500/15 dark:text-brand-200'
                        : 'border-ink-200 text-ink-600 hover:border-ink-300 dark:border-ink-700 dark:text-ink-300'
                    }`}
                  >
                    {t('share.review.version', { n: u.release_no })}
                    {u.status === 'rejected' ? ` · ${t('share.review.declined')}` : ''}
                  </button>
                ))}
              </div>
            )}

            {current?.note && (
              <p className="rounded-xl bg-ink-50 px-3 py-2 text-sm text-ink-700 dark:bg-ink-800/60 dark:text-ink-200">{current.note}</p>
            )}

            {confirmRemove && <Alert tone="error">{t('share.review.confirmRemove')}</Alert>}

            {loading && !review ? (
              <div className="flex items-center gap-2 py-6 text-sm text-ink-500" role="status">
                <Spinner className="size-4" />{t('share.review.loading')}
              </div>
            ) : review && actionable.length === 0 ? (
              <Alert tone="info">{t('share.review.noChanges')}</Alert>
            ) : review ? (
              <ul className="space-y-2">
                {actionable.map((item) => {
                  const options = SHARE_DECISIONS[item.change] || [];
                  const isConflict = item.change === 'conflict' || item.change === 'removed_modified';
                  const changedFields = item.change === 'conflict' && item.local && item.source
                    ? COMPARE_FIELDS.filter((field) => field in item.source && field in item.local && String(item.source[field] ?? '') !== String(item.local[field] ?? ''))
                    : [];
                  return (
                    <li key={item.resource_id} className="rounded-2xl border border-ink-100 p-3 dark:border-ink-800">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge>{t(`share.kind.${item.kind}`)}</Badge>
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink-900 dark:text-white">{item.title || '—'}</span>
                        <Badge tone={CHANGE_TONES[item.change]}>{t(`share.review.change.${item.change}`)}</Badge>
                      </div>

                      {isConflict && (
                        <p className="mt-2 flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                          {t('share.review.conflictWarning')}
                        </p>
                      )}

                      {changedFields.length > 0 && (
                        <dl className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                          <div className="rounded-xl bg-ink-50 p-2 dark:bg-ink-800/60">
                            <dt className="mb-1 font-semibold text-ink-500">{t('share.review.compare.here')}</dt>
                            {changedFields.map((field) => (
                              <dd key={field} className="break-words text-ink-700 dark:text-ink-200">{short(item.local[field])}</dd>
                            ))}
                          </div>
                          <div className="rounded-xl bg-brand-50/70 p-2 dark:bg-brand-500/10">
                            <dt className="mb-1 font-semibold text-brand-700 dark:text-brand-200">{t('share.review.compare.update')}</dt>
                            {changedFields.map((field) => (
                              <dd key={field} className="break-words text-ink-700 dark:text-ink-200">{short(item.source[field])}</dd>
                            ))}
                          </div>
                        </dl>
                      )}

                      {options.length > 1 && (
                        <fieldset className="mt-2 flex flex-wrap gap-2" disabled={Boolean(busy)}>
                          <legend className="sr-only">{item.title}</legend>
                          {options.map((decision) => (
                            <label
                              key={decision}
                              className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 py-1 text-xs text-ink-700 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 dark:border-ink-700 dark:text-ink-200 dark:has-[:checked]:bg-brand-500/10"
                            >
                              <input
                                type="radio"
                                className="accent-brand-600"
                                name={`share-decision-${item.resource_id}`}
                                checked={decisions[item.resource_id] === decision}
                                onChange={() => {
                                  setConfirmRemove(false);
                                  setDecisions((prev) => ({ ...prev, [item.resource_id]: decision }));
                                }}
                              />
                              {decisionLabel(t, item.change, decision)}
                            </label>
                          ))}
                        </fieldset>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </>
        )}
      </div>
    </Modal>
  );
}
