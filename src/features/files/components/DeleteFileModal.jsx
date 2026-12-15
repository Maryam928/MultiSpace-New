import { useEffect, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { useT } from '../../../contexts/LanguageContext';

export default function DeleteFileModal({ open, onClose, file, onConfirm }) {
  const { t } = useT();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (open) {
      setDeleting(false);
      setError(null);
    }
  }, [open, file?.id]);

  if (!file) return null;

  const handleDelete = async () => {
    setDeleting(true);
    setError(null);
    try {
      const res = await onConfirm(file);
      if (res?.error) {
        setError(res.error.message || 'Failed to delete file');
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
      title={t('ui.delete_file')}
      description={t('ui.move_this_file_to_trash_space_owners_hide_it_fro')}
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
            {t('ui.delete_file')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {error && (
          <div className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/50 p-3.5 dark:border-rose-900/40 dark:bg-rose-500/5">
          <AlertTriangle className="size-5 shrink-0 text-rose-600 dark:text-rose-400" />
          <div className="text-xs text-rose-800 dark:text-rose-200">
            <p className="font-semibold">{t('ui.move_to_trash')}</p>
            <p className="mt-0.5">
              Move <span className="font-semibold">“{file.title || file.name || file.file_name}”</span> to Trash? If you own the Space, it will disappear for every member until restored.
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
}
