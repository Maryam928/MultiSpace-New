import { useEffect, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import WorkspaceIcon from './WorkspaceIcon';
import { useT } from '../../../contexts/LanguageContext';

export default function DeleteSpaceModal({ open, onClose, space, onConfirm }) {
  const { t } = useT();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (open) {
      setDeleting(false);
      setError(null);
    }
  }, [open, space?.id]);

  if (!space) return null;

  const handleDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      const res = await onConfirm(space.id);
      if (res?.error) {
        setError(res.error.message || 'Failed to delete space');
        setDeleting(false);
      } else {
        setDeleting(false);
        setError(null);
        onClose();
      }
    } catch (err) {
      setError(err.message || 'An unexpected error occurred');
      setDeleting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('ui.delete_space')}
      description={t('ui.this_action_cannot_be_undone')}
      size="sm"
      footer={
        <div className="flex w-full items-center justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose} disabled={deleting}>
            {t('ui.cancel')}
          </Button>
          <Button
            variant="danger"
            type="button"
            icon={Trash2}
            loading={deleting}
            onClick={handleDelete}
          >
            {t('ui.delete_space')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {error && (
          <div className="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="flex items-center gap-3 rounded-2xl border border-ink-200 bg-ink-50/50 p-4 dark:border-ink-800 dark:bg-ink-850/50">
          <WorkspaceIcon workspace={space} size="md" />
          <div className="min-w-0 flex-1">
            <h4 className="truncate font-semibold text-ink-900 dark:text-white">{space.name}</h4>
            <p className="text-xs text-ink-500 capitalize dark:text-ink-400">{space.type} space</p>
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-2xl bg-amber-50 p-3.5 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p>
            Deleting <strong>{space.name}</strong> will permanently remove all tasks, files, connected apps, and resources belonging to this space.
          </p>
        </div>
      </div>
    </Modal>
  );
}
