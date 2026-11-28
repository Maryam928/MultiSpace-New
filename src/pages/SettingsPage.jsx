import { useEffect, useRef, useState } from 'react';
import { Sun, Moon, Monitor, Save, Trash2, Languages, User, Palette, Bell, Check, Download, RefreshCw, Upload, AlertTriangle } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Card, { CardHeader } from '../components/ui/Card';
import Button from '../components/ui/Button';
import Avatar from '../components/ui/Avatar';
import Modal from '../components/ui/Modal';
import { Field, Input, Switch } from '../components/ui/FormControls';
import Alert from '../components/ui/Alert';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { useT } from '../contexts/LanguageContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { uploadProfileAvatar, removeProfileAvatar } from '../services/profile.service';
import { getAllTasksForUser } from '../services/tasks.service';
import { getAllFilesForUser } from '../services/files.service';
import { getAllAppsForUser } from '../services/connectedApps.service';
import { deleteWorkspace } from '../services/workspaces.service';
import { exportUserReportPdf } from '../utils/exportPdf';
import { friendlyAuthError } from '../lib/authErrors';
import { DISPLAY_NAME_MAX, validateDisplayName } from '../lib/validation';
import { cn } from '../utils/cn';

const NOTIF_STORAGE_KEY = 'ms-notifications';
const DEFAULT_NOTIF_PREFS = { deadlines: true, storage: true, weekly: false };

function readNotifPrefs() {
  try {
    const raw = localStorage.getItem(NOTIF_STORAGE_KEY);
    if (raw) return { ...DEFAULT_NOTIF_PREFS, ...JSON.parse(raw) };
  } catch {}
  return DEFAULT_NOTIF_PREFS;
}

export default function SettingsPage() {
  const { theme, setTheme, accent, setAccent, preset, applyPreset, presets } = useTheme();
  const { toast } = useToast();
  const { user, profile, profileLoading, profileError, refreshProfile, updateProfile, displayName, avatarUrl } = useAuth();
  const { workspaces, refreshWorkspaces } = useWorkspaces();
  const { lang, setLang, t } = useT();

  /* ── Profile form ──────────────────────────────── */
  const savedName = profile?.display_name ?? displayName;
  const [name, setName] = useState(savedName);
  const [nameError, setNameError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const fileInputRef = useRef(null);

  /* ── Notification prefs (persisted in localStorage) ── */
  const [notifPrefs, setNotifPrefs] = useState(readNotifPrefs);

  /* ── Data export & delete ────────────────────────── */
  const [exporting, setExporting] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);

  useEffect(() => { setName(savedName); }, [savedName]);

  const dirty = name.trim() !== savedName;

  async function handleSaveProfile(e) {
    e.preventDefault();
    if (saving || !dirty) return;
    const problem = validateDisplayName(name);
    setNameError(problem);
    setSaveError('');
    if (problem) { document.getElementById('name')?.focus(); return; }
    setSaving(true);
    const { error } = await updateProfile({ display_name: name.trim() });
    setSaving(false);
    if (error) {
      setSaveError(
        error.code === 'PGRST116'
          ? "We couldn't find your profile to update. Try signing out and back in."
          : friendlyAuthError(error) === 'Something went wrong. Please try again in a moment.'
            ? t('error.profileSave')
            : friendlyAuthError(error),
      );
      return;
    }
    toast({ type: 'success', title: t('settings.profile.saved') });
  }

  async function handleAvatarChange(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user?.id || avatarUploading) return;
    setAvatarUploading(true);
    const { error } = await uploadProfileAvatar(user.id, file);
    setAvatarUploading(false);
    if (error) {
      toast({ type: 'error', title: t('error.profileSave'), description: error.message });
      return;
    }
    await refreshProfile();
    toast({ type: 'success', title: t('settings.profile.photoSaved') });
  }

  async function handleRemoveAvatar() {
    if (avatarUploading || !user?.id) return;
    setAvatarUploading(true);
    await removeProfileAvatar(user.id);
    setAvatarUploading(false);
    await refreshProfile();
    toast({ type: 'success', title: t('settings.profile.photoRemoved') });
  }

  async function handleThemeSelect(nextTheme) {
    setTheme(nextTheme);
    if (user?.id) {
      await updateProfile({ preferred_theme: nextTheme });
    }
  }

  function handleToggleNotif(key) {
    setNotifPrefs((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try { localStorage.setItem(NOTIF_STORAGE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
    toast({ type: 'success', title: t('settings.notifications.saved') });
  }

  async function handleExportData() {
    if (!user?.id || exporting) return;
    setExporting(true);
    try {
      const [tasksRes, filesRes, appsRes] = await Promise.all([
        getAllTasksForUser(user.id),
        getAllFilesForUser(user.id),
        getAllAppsForUser(user.id),
      ]);

      exportUserReportPdf({
        lang,
        account: {
          displayName: savedName,
          email: user.email,
          avatarUrl,
        },
        workspaces,
        tasks: tasksRes.data || [],
        files: filesRes.data || [],
        apps: appsRes.data || [],
      });

      toast({ type: 'success', title: t('settings.danger.exported') });
    } catch (err) {
      toast({ type: 'error', title: t('error.profileSave'), description: err.message });
    } finally {
      setExporting(false);
    }
  }

  async function handleDeleteAllData() {
    if (!user?.id || deletingAll) return;
    setDeletingAll(true);
    try {
      for (const ws of workspaces) {
        await deleteWorkspace(ws.id, user.id);
      }
      await refreshWorkspaces();
      setDeleteConfirmOpen(false);
      toast({ type: 'success', title: t('settings.danger.deleted') });
    } catch (err) {
      toast({ type: 'error', title: t('error.profileSave'), description: err.message });
    } finally {
      setDeletingAll(false);
    }
  }

  /* ── Theme cards ───────────────────────────────── */
  const THEMES = [
    { value: 'light',  label: t('settings.theme.light'),  icon: Sun,     preview: 'bg-ink-50',                              bar: 'bg-white' },
    { value: 'dark',   label: t('settings.theme.dark'),   icon: Moon,    preview: 'bg-ink-950',                             bar: 'bg-ink-800' },
    { value: 'system', label: t('settings.theme.system'), icon: Monitor, preview: 'bg-gradient-to-r from-ink-50 to-ink-950', bar: 'bg-ink-400/60' },
  ];

  /* ── Language cards ────────────────────────────── */
  const LANGS = [
    { value: 'en', label: t('settings.language.en'), dir: t('settings.language.en.dir'), nativeLang: 'en' },
    { value: 'ar', label: t('settings.language.ar'), dir: t('settings.language.ar.dir'), nativeLang: 'ar' },
  ];

  /* ── Notification prefs ────────────────────────── */
  const NOTIFICATION_PREFS = [
    { key: 'deadlines', label: t('settings.notifications.deadlines'), hint: t('settings.notifications.deadlines.hint') },
    { key: 'storage',   label: t('settings.notifications.storage'),   hint: t('settings.notifications.storage.hint') },
    { key: 'weekly',    label: t('settings.notifications.weekly'),    hint: t('settings.notifications.weekly.hint') },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('settings.eyebrow')}
        title={t('settings.title')}
        description={t('settings.description')}
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">

          {/* ── Profile ─────────────────────────── */}
          <Card>
            <CardHeader
              title={t('settings.profile.title')}
              subtitle={t('settings.profile.subtitle')}
              icon={User}
            />
            <form onSubmit={handleSaveProfile} noValidate>
              <div className="mb-6 flex flex-wrap items-center gap-4">
                <Avatar name={name || displayName} src={avatarUrl} size="lg" />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleAvatarChange}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={Upload}
                    loading={avatarUploading}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {avatarUploading ? t('settings.profile.uploadingPhoto') : t('settings.profile.changePhoto')}
                  </Button>
                  {avatarUrl && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={avatarUploading}
                      onClick={handleRemoveAvatar}
                    >
                      {t('settings.profile.removePhoto')}
                    </Button>
                  )}
                </div>
              </div>

              {profileError && (
                <Alert tone="error" className="mb-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{t('error.profileLoad')}</span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      icon={RefreshCw}
                      loading={profileLoading}
                      onClick={refreshProfile}
                    >
                      {t('common.tryAgain')}
                    </Button>
                  </div>
                </Alert>
              )}
              {saveError && <Alert tone="error" className="mb-4">{saveError}</Alert>}

              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label={t('settings.profile.name')}
                  htmlFor="name"
                  hint={t('settings.profile.name.hint')}
                  error={nameError}
                >
                  <Input
                    id="name"
                    name="display_name"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => { setName(e.target.value); if (nameError) setNameError(''); }}
                    maxLength={DISPLAY_NAME_MAX + 20}
                    disabled={saving || (profileLoading && !profile)}
                  />
                </Field>
                <Field
                  label={t('settings.profile.email')}
                  htmlFor="email"
                  hint={t('settings.profile.email.hint')}
                >
                  <Input id="email" type="email" dir="ltr" value={user?.email ?? ''} disabled readOnly />
                </Field>
              </div>

              <div className="mt-6 flex justify-end">
                <Button
                  type="submit"
                  icon={Save}
                  loading={saving}
                  disabled={!dirty || (profileLoading && !profile)}
                >
                  {saving ? t('settings.profile.saving') : t('settings.profile.save')}
                </Button>
              </div>
            </form>
          </Card>

          {/* ── Appearance ──────────────────────── */}
          <Card>
            <CardHeader
              title={t('settings.appearance.title')}
              subtitle={t('settings.appearance.subtitle')}
              icon={Palette}
            />
            <div role="radiogroup" aria-label={t('settings.appearance.title')} className="grid gap-3 sm:grid-cols-3">
              {THEMES.map(({ value, label, icon: Icon, preview, bar }) => {
                const active = theme === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleThemeSelect(value)}
                    className={cn(
                      'rounded-2xl border-2 p-3 text-start transition',
                      active
                        ? 'border-brand-500 ring-4 ring-brand-500/10'
                        : 'border-ink-200 hover:border-brand-200 dark:border-ink-700 dark:hover:border-brand-500/40',
                    )}
                  >
                    <div className={cn('mb-3 h-20 overflow-hidden rounded-xl p-2', preview)}>
                      <div className={cn('mb-1.5 h-2.5 w-2/3 rounded-full', bar)} />
                      <div className="h-2.5 w-1/3 rounded-full bg-brand-500" />
                    </div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-ink-800 dark:text-ink-100">
                      <Icon className="size-4" /> {label}
                      {active && <Check className="ms-auto size-4 text-brand-500" />}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Accent Color Palettes */}
            <div className="mt-6 border-t border-ink-100 pt-5 dark:border-ink-800">
              <p className="mb-3 text-xs font-bold tracking-wider text-ink-400 uppercase">
                {lang === 'ar' ? 'ألوان الواجهة' : 'Accent Palette'}
              </p>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                {[
                  { id: 'violet',  en: 'Violet',   ar: 'بنفسجي',   swatch: '#7c3aed' },
                  { id: 'indigo',  en: 'Indigo',   ar: 'نيلي',     swatch: '#4f46e5' },
                  { id: 'ocean',   en: 'Ocean',    ar: 'أزرق',     swatch: '#2563eb' },
                  { id: 'cyan',    en: 'Cyan',     ar: 'سماوي',    swatch: '#0891b2' },
                  { id: 'teal',    en: 'Teal',     ar: 'فيروزي',   swatch: '#0d9488' },
                  { id: 'emerald', en: 'Emerald',  ar: 'زمردي',    swatch: '#059669' },
                  { id: 'lime',    en: 'Matcha',   ar: 'زيتوني',   swatch: '#65a30d' },
                  { id: 'amber',   en: 'Amber',    ar: 'ذهبي',     swatch: '#d97706' },
                  { id: 'coral',   en: 'Coral',    ar: 'برتقالي',  swatch: '#ea580c' },
                  { id: 'sunset',  en: 'Rose',     ar: 'وردي',     swatch: '#e11d48' },
                  { id: 'fuchsia', en: 'Orchid',   ar: 'أرجواني',  swatch: '#c026d3' },
                  { id: 'slate',   en: 'Graphite', ar: 'جرافيت',   swatch: '#475569' },
                ].map((p) => {
                  const active = accent === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setAccent(p.id)}
                      className={cn(
                        'flex items-center gap-2 rounded-xl border-2 px-3 py-2 text-xs font-semibold transition',
                        active
                          ? 'border-brand-500 bg-brand-50/70 text-ink-900 dark:bg-brand-500/15 dark:text-white'
                          : 'border-ink-200 text-ink-600 hover:border-ink-300 dark:border-ink-700 dark:text-ink-300',
                      )}
                    >
                      <span className="size-4 shrink-0 rounded-full shadow-xs" style={{ backgroundColor: p.swatch }} />
                      <span className="truncate">{lang === 'ar' ? p.ar : p.en}</span>
                      {active && <Check className="ms-auto size-3.5 shrink-0 text-brand-500" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Aesthetic OS Theme Presets */}
            <div className="mt-6 border-t border-ink-100 pt-5 dark:border-ink-800">
              <p className="mb-1 text-xs font-bold tracking-wider text-ink-400 uppercase">
                {lang === 'ar' ? 'الأنماط الجمالية المصممة (10 Presets)' : 'Aesthetic OS Theme Presets'}
              </p>
              <p className="mb-3 text-xs text-ink-500 dark:text-ink-400">
                {lang === 'ar'
                  ? 'أنماط مظهرية كاملة تغير جو التطبيق والعمق اللوني بلمسة واحدة'
                  : 'Curated colorways that completely transform the ambient depth and UI accents.'}
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {presets.map((p) => {
                  const active = preset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyPreset(p.id)}
                      className={cn(
                        'flex items-center justify-between rounded-xl border-2 p-3 text-start transition',
                        active
                          ? 'border-brand-500 bg-brand-50/70 dark:bg-brand-500/15'
                          : 'border-ink-200 hover:border-ink-300 dark:border-ink-700 dark:hover:border-ink-600',
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-white/20 shadow-xs"
                          style={{ backgroundColor: p.bgColor }}
                        >
                          <span className="size-2.5 rounded-full" style={{ backgroundColor: p.primaryColor }} />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-ink-900 dark:text-white">
                            {lang === 'ar' ? p.nameAr : p.name}
                          </p>
                          <p className="truncate text-[10px] text-ink-400">
                            {lang === 'ar' ? p.taglineAr : p.tagline}
                          </p>
                        </div>
                      </div>
                      {active && <Check className="size-4 shrink-0 text-brand-500" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>

          {/* ── Language ────────────────────────── */}
          <Card>
            <CardHeader
              title={t('settings.language.title')}
              subtitle={t('settings.language.subtitle')}
              icon={Languages}
            />
            <div role="radiogroup" aria-label={t('settings.language.title')} className="grid gap-3 sm:grid-cols-2">
              {LANGS.map(({ value, label, dir, nativeLang }) => {
                const active = lang === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setLang(value)}
                    className={cn(
                      'flex items-center justify-between rounded-2xl border-2 p-4 text-start transition',
                      active
                        ? 'border-brand-500 ring-4 ring-brand-500/10'
                        : 'border-ink-200 hover:border-brand-200 dark:border-ink-700 dark:hover:border-brand-500/40',
                    )}
                  >
                    <div>
                      <p
                        className="font-semibold text-ink-900 dark:text-white"
                        lang={nativeLang}
                        dir={nativeLang === 'ar' ? 'rtl' : 'ltr'}
                      >
                        {label}
                      </p>
                      <p className="text-xs text-ink-500">{dir}</p>
                    </div>
                    {active && <Check className="size-5 shrink-0 text-brand-500" />}
                  </button>
                );
              })}
            </div>
          </Card>

        </div>

        {/* ── Right column ─────────────────────── */}
        <div className="space-y-6">

          {/* Notifications */}
          <Card>
            <CardHeader title={t('settings.notifications.title')} icon={Bell} />
            <ul className="space-y-4">
              {NOTIFICATION_PREFS.map((p) => (
                <li key={p.key} className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-ink-800 dark:text-ink-100">{p.label}</p>
                    <p className="text-xs text-ink-500 dark:text-ink-400">{p.hint}</p>
                  </div>
                  <Switch
                    checked={Boolean(notifPrefs[p.key])}
                    onChange={() => handleToggleNotif(p.key)}
                    label={p.label}
                  />
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-ink-400">{t('settings.notifications.note')}</p>
          </Card>

          {/* Danger zone */}
          <Card className="border-rose-200 dark:border-rose-500/30">
            <CardHeader
              title={t('settings.danger.title')}
              subtitle={t('settings.danger.subtitle')}
            />
            <div className="space-y-3">
              <Button
                variant="secondary"
                icon={Download}
                className="w-full"
                loading={exporting}
                onClick={handleExportData}
              >
                {exporting ? t('settings.danger.exporting') : t('settings.danger.export')}
              </Button>
              <Button
                variant="danger"
                icon={Trash2}
                className="w-full"
                disabled={workspaces.length === 0}
                onClick={() => setDeleteConfirmOpen(true)}
              >
                {t('settings.danger.delete')}
              </Button>
            </div>
          </Card>

        </div>
      </div>

      {/* Delete All Data Confirmation Modal */}
      <Modal
        open={deleteConfirmOpen}
        onClose={() => !deletingAll && setDeleteConfirmOpen(false)}
        title={t('settings.danger.confirmTitle')}
        description={t('settings.danger.confirmDesc')}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteConfirmOpen(false)} disabled={deletingAll}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" icon={Trash2} loading={deletingAll} onClick={handleDeleteAllData}>
              {deletingAll ? t('settings.danger.deleting') : t('settings.danger.delete')}
            </Button>
          </>
        }
      >
        <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/70 p-3 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-200">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-rose-500" />
          <span>{t('settings.danger.confirmDesc')}</span>
        </div>
      </Modal>
    </div>
  );
}
