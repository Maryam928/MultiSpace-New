import { useState, useId, useEffect } from 'react';
import { Globe, Trash2, ShieldCheck, AlertCircle } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Field, Input, Select } from '../../../components/ui/FormControls';
import Alert from '../../../components/ui/Alert';
import IconPicker from './IconPicker';
import { validateAppUrl } from '../../../services/connectedApps.service';
import { useT } from '../../../contexts/LanguageContext';
import { workspaceChoiceLabel } from '../../../lib/workspaceLabels';

/**
 * Modal to edit or delete an existing connected application shortcut.
 */
export default function EditAppModal({
  open,
  onClose,
  app,
  workspaces = [],
  onUpdate,
  onDelete,
}) {
  const { t } = useT();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [icon, setIcon] = useState('globe');
  const [color, setColor] = useState('sky');
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const nameId = useId();
  const urlId = useId();
  const wsId = useId();

  useEffect(() => {
    if (open && app) {
      setName(app.app_name || app.name || '');
      setUrl(app.app_url || app.url || '');
      setIcon(app.icon || 'globe');
      setColor(app.color || 'sky');
      setSelectedWorkspaceId(app.workspace_id || '');
      setConfirmDelete(false);
      setError(null);
      setSubmitting(false);
    }
  }, [open, app]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedUrl = url.trim();

    if (!trimmedName) {
      setError(t('ui.please_enter_an_app_name'));
      return;
    }

    const urlCheck = validateAppUrl(trimmedUrl);
    if (!urlCheck.valid) {
      setError(urlCheck.error);
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const res = await onUpdate(app.id, {
        appName: trimmedName,
        appUrl: urlCheck.normalizedUrl,
        icon,
        color,
        workspaceId: selectedWorkspaceId,
      });

      if (res?.error) {
        setError(res.error.message || t('apps.form.updateFailed'));
        setSubmitting(false);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err.message || t('common.unexpected'));
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    setSubmitting(true);
    try {
      const res = await onDelete(app.id);
      if (res?.error) {
        setError(res.error.message || t('apps.form.deleteFailed'));
        setSubmitting(false);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err.message || t('apps.form.removeFailed'));
      setSubmitting(false);
    }
  };

  if (!app) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('ui.edit_connected_application')}
      description={t('apps.form.editHint', { name: app.app_name || app.name })}
      size="md"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <div>
            {!confirmDelete ? (
              <Button
                variant="ghost"
                type="button"
                icon={Trash2}
                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/30"
                onClick={() => setConfirmDelete(true)}
              >
                {t('ui.remove_app')}
              </Button>
            ) : (
              <div className="flex items-center gap-1.5">
                <Button
                  variant="danger"
                  size="sm"
                  loading={submitting}
                  onClick={handleDelete}
                >
                  {t('ui.confirm_remove')}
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
            <Button variant="ghost" type="button" onClick={onClose} disabled={submitting}>
              {t('ui.cancel')}
            </Button>
            <Button type="submit" form="edit-app-form" loading={submitting}>
              {t('ui.save_changes')}
            </Button>
          </div>
        </div>
      }
    >
      <form id="edit-app-form" onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert tone="error" title={error} />}

        {workspaces.length > 1 && (
          <Field
            label={t('ui.assigned_space')}
            htmlFor={wsId}
            hint={t('ui.move_this_application_to_another_workspace')}
          >
            <Select
              id={wsId}
              value={selectedWorkspaceId}
              onChange={(e) => setSelectedWorkspaceId(e.target.value)}
              options={workspaces.map((w) => ({
                value: w.id,
                label: `${workspaceChoiceLabel(w, t('invites.shared'))} (${['study', 'coding', 'work', 'personal', 'custom'].includes(w.type) ? t(`spaces.kind.${w.type}`) : w.type})`,
              }))}
            />
          </Field>
        )}

        <Field label={t('ui.application_name')} htmlFor={nameId}>
          <Input
            id={nameId}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoFocus
          />
        </Field>

        <Field label={t('ui.website_url_or_app_link')} htmlFor={urlId}>
          <div className="relative">
            <Input
              id={urlId}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="pe-9 font-mono text-xs"
              required
            />
            <Globe className="pointer-events-none absolute inset-y-0 end-3 my-auto size-4 text-ink-400" />
          </div>
        </Field>

        <IconPicker
          selectedIcon={icon}
          selectedColor={color}
          onSelectIcon={setIcon}
          onSelectColor={setColor}
        />
      </form>
    </Modal>
  );
}
