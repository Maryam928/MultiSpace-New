import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckSquare, FileText, Folder, StickyNote, Upload } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import Badge from '../../../components/ui/Badge';
import Alert from '../../../components/ui/Alert';
import Spinner from '../../../components/ui/Spinner';
import { Field, Input } from '../../../components/ui/FormControls';
import { useToast } from '../../../contexts/ToastContext';
import { useT } from '../../../contexts/LanguageContext';
import { getPublishOverview, publishShareContent } from '../../../services/shareOnly.service';

const KINDS = ['folder', 'file', 'note', 'task'];
const KIND_ICONS = { folder: Folder, file: FileText, note: StickyNote, task: CheckSquare };

function itemKey(item) {
  return `${item.kind}:${item.id}`;
}

/** Selectable only when publishing it would send something new. */
function isSendable(item) {
  return !item.published || item.changed;
}

/**
 * Owner-only: choose which folders, files, notes and starter tasks are published
 * to Share Only recipients. Nothing is published automatically.
 */
export default function PublishShareModal({ open, workspace, onClose, onPublished }) {
  const { t } = useT();
  const { toast } = useToast();
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [removals, setRemovals] = useState(() => new Set());
  const [note, setNote] = useState('');
  const [publishing, setPublishing] = useState(false);

  const load = useCallback(async () => {
    if (!workspace?.id) return;
    setLoading(true);
    setError('');
    const { data, error: apiErr } = await getPublishOverview(workspace.id);
    setLoading(false);
    if (apiErr) {
      setOverview(null);
      setError(apiErr.message || t('share.error.load'));
      return;
    }
    const items = Array.isArray(data?.items) ? data.items : [];
    const firstPublish = !data?.publication || !data.publication.latest_release_no;
    // First publish: everything except finished tasks. Later: only changed items.
    const initial = new Set(items
      .filter((item) => (firstPublish
        ? !(item.kind === 'task' && item.task_status === 'done')
        : item.published && item.changed))
      .map(itemKey));
    setSelected(initial);
    setRemovals(new Set((data?.removable || []).map((row) => row.resource_id)));
    setOverview({ ...data, items });
  }, [workspace?.id, t]);

  useEffect(() => {
    if (!open) {
      setOverview(null);
      setNote('');
      setError('');
      return;
    }
    load();
  }, [open, load]);

  const grouped = useMemo(() => {
    const map = Object.fromEntries(KINDS.map((kind) => [kind, []]));
    for (const item of overview?.items || []) map[item.kind]?.push(item);
    return map;
  }, [overview]);

  const sendable = (overview?.items || []).filter((item) => selected.has(itemKey(item)) && isSendable(item));
  const canPublish = sendable.length + removals.size > 0;

  function toggle(set, setter, key) {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setter(next);
  }

  async function publish() {
    if (!canPublish) {
      setError(t('share.publish.nothing'));
      return;
    }
    setPublishing(true);
    setError('');
    const { data, error: apiErr } = await publishShareContent(workspace.id, sendable, [...removals], note);
    setPublishing(false);
    if (apiErr) {
      setError(apiErr.message);
      return;
    }
    toast({
      title: t('share.publish.success', { n: data?.release_no ?? '' }),
      description: data?.delivered ? t('share.publish.delivered', { count: data.delivered }) : undefined,
      type: 'success',
    });
    onPublished?.(data);
    onClose();
  }

  const totalItems = overview?.items?.length || 0;
  const removable = overview?.removable || [];

  return (
    <Modal
      open={open}
      onClose={publishing ? () => {} : onClose}
      title={t('share.publish.title')}
      description={t('share.publish.description')}
      size="lg"
      footer={(
        <>
          <Button variant="secondary" disabled={publishing} onClick={onClose}>{t('common.cancel')}</Button>
          <Button icon={Upload} loading={publishing} disabled={loading || !overview || !canPublish} onClick={publish}>
            {t('share.publish.submit')}
          </Button>
        </>
      )}
    >
      <div className="space-y-4">
        {error && <Alert tone="error">{error}</Alert>}
        {loading && !overview ? (
          <div className="flex items-center gap-2 py-8 text-sm text-ink-500" role="status">
            <Spinner className="size-4" />
            {t('share.publish.loading')}
          </div>
        ) : overview && totalItems === 0 && removable.length === 0 ? (
          <Alert tone="info">{t('share.publish.empty')}</Alert>
        ) : overview ? (
          <>
            {KINDS.map((kind) => grouped[kind].length > 0 && (
              <section key={kind}>
                <h3 className="mb-2 text-xs font-bold tracking-wide text-ink-400 uppercase">{t(`share.publish.kind.${kind}`)}</h3>
                <ul className="space-y-1.5">
                  {grouped[kind].map((item) => {
                    const Icon = KIND_ICONS[kind];
                    const key = itemKey(item);
                    const sendableItem = isSendable(item);
                    const state = !item.published ? 'new' : item.changed ? 'changed' : 'published';
                    return (
                      <li key={key}>
                        <label className={`flex items-center gap-3 rounded-xl border px-3 py-2 text-sm transition ${
                          sendableItem
                            ? 'cursor-pointer border-ink-200 hover:border-brand-300 dark:border-ink-700 dark:hover:border-brand-500'
                            : 'border-ink-100 opacity-70 dark:border-ink-800'
                        }`}>
                          <input
                            type="checkbox"
                            className="accent-brand-600"
                            disabled={!sendableItem || publishing}
                            checked={sendableItem && selected.has(key)}
                            onChange={() => toggle(selected, setSelected, key)}
                          />
                          <Icon className="size-4 shrink-0 text-ink-400" />
                          <span className="min-w-0 flex-1 truncate text-ink-800 dark:text-ink-100">{item.title}</span>
                          <Badge tone={state === 'new' ? 'mint' : state === 'changed' ? 'peach' : 'neutral'}>
                            {t(`share.publish.state.${state}`)}
                          </Badge>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}

            {removable.length > 0 && (
              <section>
                <h3 className="mb-1 text-xs font-bold tracking-wide text-ink-400 uppercase">{t('share.publish.removed')}</h3>
                <p className="mb-2 text-xs text-ink-500 dark:text-ink-400">{t('share.publish.removedHint')}</p>
                <ul className="space-y-1.5">
                  {removable.map((row) => {
                    const Icon = KIND_ICONS[row.kind] || FileText;
                    return (
                      <li key={row.resource_id}>
                        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-ink-200 px-3 py-2 text-sm dark:border-ink-700">
                          <input
                            type="checkbox"
                            className="accent-brand-600"
                            disabled={publishing}
                            checked={removals.has(row.resource_id)}
                            onChange={() => toggle(removals, setRemovals, row.resource_id)}
                          />
                          <Icon className="size-4 shrink-0 text-ink-400" />
                          <span className="min-w-0 flex-1 truncate text-ink-500 line-through dark:text-ink-400">{row.title || t(`share.kind.${row.kind}`)}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <Field label={t('share.publish.note')} htmlFor="share-publish-note">
              <Input
                id="share-publish-note"
                maxLength={500}
                value={note}
                disabled={publishing}
                onChange={(event) => setNote(event.target.value)}
              />
            </Field>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
