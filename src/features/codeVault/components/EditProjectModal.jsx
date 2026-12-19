import { useState, useId, useEffect } from 'react';
import { Pencil, GitBranch, Trash2 } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Field, Input, Select } from '../../../components/ui/FormControls';
import Alert from '../../../components/ui/Alert';
import { useT } from '../../../contexts/LanguageContext';

const COMMON_LANGUAGES = [
  { value: 'JavaScript', label: 'JavaScript' },
  { value: 'TypeScript', label: 'TypeScript' },
  { value: 'Python', label: 'Python' },
  { value: 'Rust', label: 'Rust' },
  { value: 'Go', label: 'Go' },
  { value: 'Java', label: 'Java' },
  { value: 'C++', label: 'C++' },
  { value: 'PHP', label: 'PHP' },
  { value: 'HTML/CSS', label: 'HTML/CSS' },
  { value: 'Other', label: 'Other' },
];

/**
 * Modal to update coding project metadata or delete the project.
 */
export default function EditProjectModal({
  open,
  onClose,
  project,
  onUpdate,
  onDelete,
}) {
  const { t } = useT();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [language, setLanguage] = useState('JavaScript');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const nameId = useId();
  const descId = useId();
  const repoId = useId();
  const langId = useId();

  useEffect(() => {
    if (open && project) {
      setName(project.project_name || project.name || '');
      setDescription(project.description || '');
      setRepoUrl(project.repo_url || '');
      setLanguage(project.language || 'JavaScript');
      setConfirmDelete(false);
      setError(null);
      setLoading(false);
    }
  }, [open, project]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t('ui.project_name_is_required'));
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await onUpdate(project.id, {
        projectName: trimmed,
        description: description.trim(),
        repoUrl: repoUrl.trim(),
        language,
      });

      if (res?.error) {
        setError(res.error.message || t('vault.form.updateFailed'));
      } else {
        onClose();
      }
    } catch (err) {
      setError(err.message || t('common.unexpected'));
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    setLoading(true);
    try {
      const res = await onDelete(project.id);
      if (res?.error) {
        setError(res.error.message || t('vault.form.deleteFailed'));
      } else {
        onClose();
      }
    } catch (err) {
      setError(err.message || t('vault.form.deleteFailed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('ui.edit_coding_project')}
      description={t('ui.update_project_details_and_github_repository_syn')}
      size="md"
      footer={
        <div className="flex w-full items-center justify-between">
          <div>
            {!onDelete ? null : !confirmDelete ? (
              <Button
                variant="ghost"
                icon={Trash2}
                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/30"
                onClick={() => setConfirmDelete(true)}
              >
                {t('ui.delete_project')}
              </Button>
            ) : (
              <div className="flex items-center gap-1">
                <Button
                  variant="danger"
                  size="sm"
                  loading={loading}
                  onClick={handleDelete}
                >
                  {t('ui.confirm_delete')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmDelete(false)}
                >
                  {t('ui.cancel')}
                </Button>
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose} disabled={loading}>
              {t('ui.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={loading}
              onClick={handleSubmit}
            >
              {t('ui.save_changes')}
            </Button>
          </div>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert tone="error" title={error} />}

        <Field label={t('ui.project_name')} htmlFor={nameId}>
          <Input
            id={nameId}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoFocus
          />
        </Field>

        <Field label={t('ui.primary_language')} htmlFor={langId}>
          <Select
            id={langId}
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            options={COMMON_LANGUAGES}
          />
        </Field>

        <Field
          label={t('ui.github_repository_url')}
          htmlFor={repoId}
          hint={t('ui.public_github_repository_url_eg_httpsgithubcomfa')}
        >
          <div className="relative">
            <Input
              id={repoId}
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/username/repository"
              className="pe-9 font-mono text-xs"
            />
            <GitBranch className="pointer-events-none absolute inset-y-0 end-3 my-auto size-4 text-ink-400" />
          </div>
        </Field>

        <Field label={t('ui.description')} htmlFor={descId}>
          <textarea
            id={descId}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-xl border border-ink-200 bg-white p-3 text-sm text-ink-800 placeholder:text-ink-400 transition focus:border-brand-400 focus:ring-4 focus:ring-brand-500/10 focus:outline-none dark:border-ink-700 dark:bg-ink-850 dark:text-ink-100"
          />
        </Field>
      </form>
    </Modal>
  );
}
