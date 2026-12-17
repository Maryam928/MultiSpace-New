import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Sun, Moon, Monitor, Save, Trash2, Languages, User, Palette, Bell, Check, Download, RefreshCw, Upload, AlertTriangle, ShieldCheck, Brain } from 'lucide-react';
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
import MemorySettingsCard from '../features/mia/MemorySettingsCard';
import DeleteAccountCard from '../features/account/DeleteAccountCard';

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
  const { theme, setTheme, preset, applyPreset, presets } = useTheme();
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
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(() => (['account', 'appearance', 'notifications', 'privacy', 'memory'].includes(searchParams.get('tab')) ? searchParams.get('tab') : 'account'));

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
      // Only spaces the user owns can be deleted; shared spaces are left to their owners.
      for (const ws of workspaces.filter((w) => w.my_role === 'owner')) {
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
    { value: 'light',  label: t('settings.theme.light'),  icon: Sun },
    { value: 'dark',   label: t('settings.theme.dark'),   icon: Moon },
    { value: 'system', label: t('settings.theme.system'), icon: Monitor },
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

  const SETTINGS_TABS = [
    { id: 'account', icon: User, label: lang === 'ar' ? 'الحساب' : 'Account' },
    { id: 'appearance', icon: Palette, label: lang === 'ar' ? 'المظهر' : 'Appearance' },
    { id: 'notifications', icon: Bell, label: lang === 'ar' ? 'الإشعارات' : 'Notifications' },
    { id: 'privacy', icon: ShieldCheck, label: lang === 'ar' ? 'الخصوصية والبيانات' : 'Privacy & data' },
    { id: 'memory', icon: Brain, label: lang === 'ar' ? 'ذاكرة MIA' : 'MIA memory' },
  ];
  const currentPreset = presets.find((p) => p.id === preset);

  return (
    // Wide screens: section menu on the side + a readable form column, centred as one block.
    // Small screens: the menu becomes a row of tabs above the form.
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        eyebrow={t('settings.eyebrow')}
        title={t('settings.title')}
        description={t('settings.description')}
      />

      <div className="grid gap-6 lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-8">
      <div role="tablist" aria-orientation="vertical" aria-label={t('settings.title')} className="settings-nav -mt-1 flex gap-8 overflow-x-auto border-b border-ink-200 [scrollbar-width:none] lg:sticky lg:top-24 lg:mt-0 lg:flex-col lg:gap-0.5 lg:self-start lg:border-b-0 dark:border-ink-800">
        {SETTINGS_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={cn(
              'ms-tab flex items-center gap-2.5 pb-3 text-[13px] font-medium whitespace-nowrap transition-colors duration-200 lg:rounded-lg lg:px-3 lg:py-2 lg:text-start',
              tab === item.id ? 'text-brand-700 lg:bg-brand-50 dark:text-brand-200 lg:dark:bg-brand-500/15' : 'text-ink-700 hover:text-ink-900 lg:hover:bg-ink-100 dark:text-ink-400 dark:hover:text-white lg:dark:hover:bg-ink-800',
            )}
          >
            <item.icon className="hidden size-4 shrink-0 lg:block" aria-hidden="true" />
            {item.label}
          </button>
        ))}
      </div>

      <div key={tab} className="ms-page flex min-w-0 max-w-3xl flex-col gap-5">

          {/* ── Profile ─────────────────────────── */}
          {tab === 'account' && <Card>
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
                    className="w-full sm:w-auto"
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
                      className="w-full sm:w-auto"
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
                    maxLength={DISPLAY_NAME_MAX}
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
          </Card>}

          {/* ── Appearance ──────────────────────── */}
          {tab === 'appearance' && <>
          <Card className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-[15px] font-semibold text-ink-900 dark:text-white">{lang === 'ar' ? 'وضع العرض' : 'Display mode'}</h3>
              <p className="mt-1 text-xs text-ink-600 dark:text-ink-400">{t('settings.appearance.subtitle')}</p>
            </div>
            <div role="radiogroup" aria-label={t('settings.appearance.title')} className="flex gap-2">
              {THEMES.map(({ value, label, icon: Icon }) => {
                const active = theme === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleThemeSelect(value)}
                    className={cn(
                      'inline-flex h-9 min-w-20 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition',
                      active
                        ? 'border-brand-600 bg-brand-600 text-white'
                        : 'border-ink-200 bg-white text-ink-800 hover:border-brand-200 dark:border-ink-700 dark:bg-ink-900 dark:text-ink-200',
                    )}
                  >
                    <Icon className="size-3.5" /> {label}
                  </button>
                );
              })}
            </div>
          </Card>
          <section>
            {/* Aesthetic OS Theme Presets */}
            <div>
              <div className="mb-3 flex items-end justify-between gap-3">
                <div>
                  <h4 className="text-[22px] font-bold tracking-tight text-ink-900 dark:text-white">{lang === 'ar' ? 'معرض الثيمات' : 'Theme library'}</h4>
                  <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-400">{lang === 'ar' ? `${presets.length} ثيم، وكل ثيم متاح بالوضعين الفاتح والداكن.` : `${presets.length} palettes, each available in Light and Dark.`}</p>
                </div>
                <span className="shrink-0 text-[11px] font-medium text-ink-400">{presets.length} {lang === 'ar' ? 'ثيم' : 'palettes'}</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {presets.map((p) => {
                  const active = preset === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyPreset(p.id)}
                      className={cn(
                        'min-w-0 rounded-xl border bg-white p-3.5 text-start transition hover:border-brand-200 dark:bg-ink-900',
                        active
                          ? 'border-brand-600 ring-1 ring-brand-600'
                          : 'border-ink-200 dark:border-ink-800',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-[15px] font-semibold text-ink-900 dark:text-white">{lang === 'ar' ? p.nameAr : p.name}</p>
                        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: p.primaryColor }} />
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        {[['Light', false], ['Dark', true]].map(([modeLabel, dark]) => (
                          <div key={modeLabel} className={cn('overflow-hidden rounded-md border p-1.5', dark ? 'border-[#34303c] bg-[#211d2b]' : 'border-[#e9e5f0] bg-[#f8f7fb]')}>
                            <div className="flex gap-1">
                              <span className="h-1.5 w-1/3 rounded-sm" style={{ backgroundColor: p.primaryColor }} />
                              <span className={cn('h-1.5 w-1/2 rounded-sm', dark ? 'bg-[#474151]' : 'bg-white')} />
                            </div>
                            <div className="mt-1.5 grid grid-cols-3 gap-1">
                              <span className={cn('h-6 rounded-sm', dark ? 'bg-[#302b39]' : 'bg-white')} />
                              <span className={cn('h-6 rounded-sm', dark ? 'bg-[#302b39]' : 'bg-white')} />
                              <span className="h-6 rounded-sm" style={{ backgroundColor: `${p.primaryColor}35` }} />
                            </div>
                            <p className={cn('mt-1 text-[7px] font-bold', dark ? 'text-[#b9b3c5]' : 'text-ink-400')}>{lang === 'ar' ? (dark ? 'داكن' : 'فاتح') : modeLabel}</p>
                          </div>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
          <section className="flex flex-col gap-3 rounded-xl bg-brand-50 p-4 sm:flex-row sm:items-center sm:justify-between dark:bg-brand-500/10">
            <div>
              <p className="text-[11px] font-semibold text-brand-600 dark:text-brand-300">{lang === 'ar' ? 'المظهر الحالي' : 'Current appearance'}</p>
              <p className="mt-1 text-lg font-semibold text-ink-900 dark:text-white">{currentPreset ? (lang === 'ar' ? currentPreset.nameAr : currentPreset.name) : '—'} · {THEMES.find((x) => x.value === theme)?.label}</p>
              <p className="mt-0.5 text-xs text-ink-600 dark:text-ink-400">{lang === 'ar' ? 'المظهر بيتطبق على حسابك في الكمبيوتر والموبايل.' : 'Appearance follows your account across desktop and mobile.'}</p>
            </div>
            <Button variant="secondary" onClick={() => { applyPreset('lavender-haze'); handleThemeSelect('light'); }}>{lang === 'ar' ? 'رجوع للافتراضي' : 'Reset to default'}</Button>
          </section>
          </>}

          {/* ── Language ────────────────────────── */}
          {tab === 'account' && <Card>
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
          </Card>}

        {/* ── Notifications / privacy ─────────── */}
        <div className="contents">

          {/* Notifications */}
          {tab === 'notifications' && <Card>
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
          </Card>}

          {tab === 'memory' && <MemorySettingsCard />}

          {/* Danger zone */}
          {tab === 'privacy' && <Card className="border-rose-200 dark:border-rose-500/30">
            <CardHeader
              title={t('settings.danger.title')}
              subtitle={t('settings.danger.subtitle')}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                icon={Download}
                loading={exporting}
                onClick={handleExportData}
              >
                {exporting ? t('settings.danger.exporting') : t('settings.danger.export')}
              </Button>
              <Button
                variant="danger"
                icon={Trash2}
                disabled={workspaces.length === 0}
                onClick={() => setDeleteConfirmOpen(true)}
              >
                {t('settings.danger.delete')}
              </Button>
            </div>
          </Card>}
          {tab === 'privacy' && <DeleteAccountCard />}
          {tab === 'privacy' && (
            <p className="text-[13px] text-ink-500 dark:text-ink-400">
              {lang === 'ar' ? 'للاطلاع على ' : 'Read the '}
              <Link to="/privacy" className="font-semibold text-brand-700 hover:underline dark:text-brand-300">{lang === 'ar' ? 'سياسة الخصوصية' : 'Privacy Policy'}</Link>
              {lang === 'ar' ? ' و' : ' and '}
              <Link to="/terms" className="font-semibold text-brand-700 hover:underline dark:text-brand-300">{lang === 'ar' ? 'شروط الاستخدام' : 'Terms of Use'}</Link>.
            </p>
          )}

        </div>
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
