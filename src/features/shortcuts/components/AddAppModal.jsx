import { useState, useId, useEffect } from 'react';
import { Globe, Plus, Sparkles, ExternalLink, ShieldCheck, AlertCircle } from 'lucide-react';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import { Field, Input, Select } from '../../../components/ui/FormControls';
import Alert from '../../../components/ui/Alert';
import IconPicker from './IconPicker';
import { validateAppUrl, SUGGESTED_APPS } from '../../../services/connectedApps.service';
import { useT } from '../../../contexts/LanguageContext';
import { workspaceChoiceLabel } from '../../../lib/workspaceLabels';

/**
 * Modal to connect a web application or desktop shortcut to a workspace.
 */
export default function AddAppModal({
  open,
  onClose,
  workspaceId = '',
  workspaces = [],
  initialData = null,
  onSave,
}) {
  const { t } = useT();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [icon, setIcon] = useState('globe');
  const [color, setColor] = useState('sky');
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState('');
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const nameId = useId();
  const urlId = useId();
  const wsId = useId();

  useEffect(() => {
    if (open) {
      if (initialData) {
        setName(initialData.name || '');
        setUrl(initialData.url || '');
        setIcon(initialData.icon || 'globe');
        setColor(initialData.color || 'sky');
      } else {
        setName('');
        setUrl('');
        setIcon('globe');
        setColor('sky');
      }
      setSelectedWorkspaceId(workspaceId || workspaces[0]?.id || '');
      setError(null);
      setSubmitting(false);
    }
  }, [open, workspaceId, workspaces, initialData]);

  const handleApplyPreset = (preset) => {
    setName(preset.name);
    setUrl(preset.url);
    setIcon(preset.icon);
    setColor(preset.color);
    setError(null);
  };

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

    const targetSpace = selectedWorkspaceId || workspaceId;
    if (!targetSpace) {
      setError(t('ui.please_select_a_space_to_assign_this_application'));
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const res = await onSave({
        workspaceId: targetSpace,
        appName: trimmedName,
        appUrl: urlCheck.normalizedUrl,
        icon,
        color,
      });

      if (res?.error) {
        setError(res.error.message || t('apps.form.connectFailed'));
      } else {
        onClose();
      }
    } catch (err) {
      setError(err.message || t('common.unexpected'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('ui.connect_an_application')}
      description={t('ui.add_a_fast_oneclick_launcher_to_your_space_opens')}
      size="md"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <Button variant="ghost" type="button" onClick={onClose} disabled={submitting}>
            {t('ui.cancel')}
          </Button>
          <Button type="submit" form="app-form" loading={submitting}>
            {t('ui.connect_application')}
          </Button>
        </div>
      }
    >
      <form id="app-form" onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert tone="error" title={error} />}

        {/* Quick Suggestion Chips */}
        <div>
          <label className="block text-xs font-semibold text-ink-500 uppercase tracking-wider mb-2">
            {t('ui.quick_presets')}
          </label>
          <div className="flex flex-wrap gap-1.5">
            {[
              { name: 'ChatGPT', url: 'https://chatgpt.com', icon: 'chatgpt', color: 'emerald' },
              { name: 'GitHub', url: 'https://github.com', icon: 'github', color: 'violet' },
              { name: 'Gmail', url: 'https://mail.google.com', icon: 'gmail', color: 'rose' },
              { name: 'Google Drive', url: 'https://drive.google.com', icon: 'gdrive', color: 'mint' },
              { name: 'Google Docs', url: 'https://docs.google.com', icon: 'gdocs', color: 'blue' },
              { name: 'LinkedIn', url: 'https://www.linkedin.com', icon: 'linkedin', color: 'sky' },
              { name: 'VS Code', url: 'https://vscode.dev', icon: 'vscode', color: 'cyan' },
              { name: 'Notion', url: 'https://www.notion.so', icon: 'notion', color: 'lavender' },
              { name: 'WhatsApp', url: 'https://web.whatsapp.com', icon: 'whatsapp', color: 'teal' },
              { name: 'Figma', url: 'https://www.figma.com', icon: 'figma', color: 'fuchsia' },
            ].map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => handleApplyPreset(preset)}
                className="inline-flex items-center gap-1 rounded-lg border border-ink-200 bg-white px-2.5 py-1 text-xs font-medium text-ink-700 transition hover:border-brand-300 hover:text-brand-600 dark:border-ink-700 dark:bg-ink-800 dark:text-ink-300 dark:hover:text-brand-300"
              >
                <Plus className="size-3 text-ink-400" />
                {preset.name}
              </button>
            ))}
          </div>
        </div>

        {/* Assign to Specific Space */}
        {workspaces.length > 1 && (
          <Field
            label={t('ui.assign_to_space')}
            htmlFor={wsId}
            hint={t('ui.each_space_maintains_its_own_dedicated_apps_and')}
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

        {/* App Name */}
        <Field label={t('ui.application_name')} htmlFor={nameId}>
          <Input
            id={nameId}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('apps.form.namePh')}
            required
            autoFocus
          />
        </Field>

        {/* Website URL */}
        <Field
          label={t('ui.website_url_or_app_link')}
          htmlFor={urlId}
          hint={t('apps.form.urlHint')}
        >
          <div className="relative">
            <Input
              id={urlId}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com"
              className="pe-9 font-mono text-xs"
              required
            />
            <Globe className="pointer-events-none absolute inset-y-0 end-3 my-auto size-4 text-ink-400" />
          </div>
        </Field>

        {/* Visual Icon & Color Picker */}
        <IconPicker
          selectedIcon={icon}
          selectedColor={color}
          onSelectIcon={setIcon}
          onSelectColor={setColor}
        />

        {/* Launcher Architecture Notice */}
        <div className="rounded-2xl border border-ink-100 bg-ink-50/70 p-3 text-xs text-ink-500 dark:border-ink-800 dark:bg-ink-850/60 dark:text-ink-400">
          <div className="flex items-start gap-2">
            <ShieldCheck className="size-4 shrink-0 text-brand-500 mt-0.5" />
            <p>
              <strong>{t('ui.app_launcher_mode')}</strong> {t('apps.form.secureOpen')}{' '}
              <code className="text-brand-600 dark:text-brand-300">rel="noopener noreferrer"</code>.
              {t('ui.does_not_read_private_emails_modify_accounts_or')}
            </p>
          </div>
        </div>
      </form>
    </Modal>
  );
}
