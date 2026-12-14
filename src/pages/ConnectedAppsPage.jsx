import { useState, useEffect, useCallback, useMemo } from 'react';
import { Plus, Info, Plug, RefreshCw, Sparkles, ShieldCheck, Link2 } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Button from '../components/ui/Button';
import SearchInput from '../components/ui/SearchInput';
import EmptyState from '../components/ui/EmptyState';
import Spinner from '../components/ui/Spinner';
import Alert from '../components/ui/Alert';
import ShortcutCard from '../features/shortcuts/components/ShortcutCard';
import WorkspaceIcon from '../features/workspaces/components/WorkspaceIcon';
import AddAppModal from '../features/shortcuts/components/AddAppModal';
import EditAppModal from '../features/shortcuts/components/EditAppModal';
import InAppMiniWindow from '../features/shortcuts/components/InAppMiniWindow';
import ConnectRealAccountModal from '../features/shortcuts/components/ConnectRealAccountModal';
import BrandAppIcon from '../features/shortcuts/components/BrandAppIcon';
import SuggestedAppsBar from '../features/shortcuts/components/SuggestedAppsBar';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { useAuth } from '../contexts/AuthContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useToast } from '../contexts/ToastContext';
import { useT } from '../contexts/LanguageContext';
import {
  getAppsForWorkspace,
  getAllAppsForUser,
  createConnectedApp,
  updateConnectedApp,
  deleteConnectedApp,
} from '../services/connectedApps.service';

export default function ConnectedAppsPage() {
  const { workspaceId, workspace, scoped } = useSpaceScope();
  const { user } = useAuth();
  const { workspaces } = useWorkspaces();
  const { toast } = useToast();
  const { t, lang } = useT();

  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');

  // Modal states
  const [addOpen, setAddOpen] = useState(false);
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [editingApp, setEditingApp] = useState(null);
  const [viewerApp, setViewerApp] = useState(null);
  const [presetData, setPresetData] = useState(null);
  const readOnlySpace = scoped && (workspace?.my_role === 'viewer' || workspace?.is_readonly);

  const spaceMap = useMemo(() => {
    return new Map(workspaces.map((w) => [w.id, w.name]));
  }, [workspaces]);

  // Viewers can open apps but never add/edit/remove them. Editors are included
  // here because their role is the DB-backed "full access" role.
  const writableSpaceIds = useMemo(
    () =>
      new Set(
        workspaces
          .filter((w) => w.my_role !== 'viewer' && !w.is_readonly)
          .map((w) => w.id),
      ),
    [workspaces],
  );
  const canWriteInSpace = useCallback(
    (spaceId) => Boolean(spaceId && writableSpaceIds.has(spaceId)),
    [writableSpaceIds],
  );
  const writableWorkspaces = useMemo(
    () => workspaces.filter((w) => writableSpaceIds.has(w.id)),
    [workspaces, writableSpaceIds],
  );
  const canAddApps = scoped
    ? canWriteInSpace(workspaceId)
    : writableSpaceIds.size > 0;

  const fetchApps = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError(null);
    try {
      const res =
        scoped && workspaceId
          ? await getAppsForWorkspace(workspaceId)
          : await getAllAppsForUser(user.id);

      if (res.error) {
        setError(res.error.message);
      } else {
        const mapped = (res.data || []).map((a) => ({
          ...a,
          name: a.app_name || a.name,
          url: a.app_url || a.url,
        }));
        setApps(mapped);
      }
    } catch (err) {
      setError(err.message || 'Failed to load apps');
    } finally {
      setLoading(false);
    }
  }, [scoped, workspaceId, user?.id]);

  useEffect(() => {
    fetchApps();
  }, [fetchApps]);

  const handleCreateApp = async (data) => {
    const targetSpace = data.workspaceId || (scoped ? workspaceId : workspaces[0]?.id);
    if (!targetSpace) {
      toast({ title: 'Please select a space first', type: 'error' });
      return { error: new Error('No space selected') };
    }
    if (!canWriteInSpace(targetSpace)) {
      toast({ title: 'Read-only space', type: 'error' });
      return { error: new Error('You have read-only access to this space') };
    }

    const { data: created, error: apiErr } = await createConnectedApp({
      userId: user.id,
      workspaceId: targetSpace,
      appName: data.appName,
      appUrl: data.appUrl,
      icon: data.icon,
      color: data.color,
    });

    if (apiErr) {
      toast({ title: 'Could not connect app', description: apiErr.message, type: 'error' });
      return { error: apiErr };
    }

    const normalized = {
      ...created,
      name: created.app_name,
      url: created.app_url,
    };

    setApps((prev) => [normalized, ...prev]);
    toast({
      title: 'App connected',
      description: `“${normalized.name}” is now accessible in this space.`,
      type: 'success',
    });
    return { data: normalized, error: null };
  };

  const handleUpdateApp = async (appId, patch) => {
    const target = apps.find((a) => a.id === appId);
    if (!canWriteInSpace(target?.workspace_id)) {
      toast({ title: 'Read-only space', type: 'error' });
      return { error: new Error('You have read-only access to this space') };
    }

    const { data: updated, error: apiErr } = await updateConnectedApp(appId, user.id, patch);
    if (apiErr) {
      toast({ title: 'Could not update app', description: apiErr.message, type: 'error' });
      return { error: apiErr };
    }

    const normalized = {
      ...updated,
      name: updated.app_name,
      url: updated.app_url,
    };

    setApps((prev) => prev.map((a) => (a.id === appId ? normalized : a)));
    toast({
      title: 'App updated',
      description: `“${normalized.name}” settings have been saved.`,
      type: 'success',
    });
    return { data: normalized, error: null };
  };

  const handleDeleteApp = async (appId) => {
    const target = apps.find((a) => a.id === appId);
    const appName = target?.name || 'Application';
    if (!canWriteInSpace(target?.workspace_id)) {
      toast({ title: 'Read-only space', type: 'error' });
      return { error: new Error('You have read-only access to this space') };
    }

    const { error: apiErr } = await deleteConnectedApp(appId, user.id);
    if (apiErr) {
      toast({ title: 'Could not remove app', description: apiErr.message, type: 'error' });
      return { error: apiErr };
    }

    setApps((prev) => prev.filter((a) => a.id !== appId));
    toast({
      title: 'App removed',
      description: `“${appName}” was removed from this workspace.`,
      type: 'success',
    });
    return { error: null };
  };

  const handleSelectSuggestion = (suggestion) => {
    setPresetData(suggestion);
    setAddOpen(true);
  };

  const q = query.trim().toLowerCase();
  const filtered = apps.filter((s) => !q || `${s.name} ${s.url}`.toLowerCase().includes(q));

  const addAction = canAddApps ? (
    <div className="flex items-center gap-2">
      <Button
        variant="secondary"
        icon={Link2}
        onClick={() => setConnectModalOpen(true)}
      >
        {lang === 'ar' ? 'ربط الحسابات' : 'Connect accounts'}
      </Button>
      <Button
        icon={Plus}
        onClick={() => {
          setPresetData(null);
          setAddOpen(true);
        }}
      >
        Connect App
      </Button>
    </div>
  ) : null;

  return (
    <div>
      {scoped ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-ink-900 dark:text-white">
              {workspace?.name} Connected Apps
            </h2>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              Web shortcuts and application launchers connected to this space
            </p>
            {readOnlySpace && (
              <p className="mt-1 text-xs text-ink-500 dark:text-ink-400">
                {lang === 'ar' ? 'التطبيقات ظاهرة للعرض، وبيانات الحسابات الشخصية تظل خاصة.' : 'Apps are visible here; personal account details stay private.'}
              </p>
            )}
          </div>
          <div className="flex gap-2">{addAction}</div>
        </div>
      ) : (
        <PageHeader
          eyebrow={t('apps.eyebrow')}
          title={t('apps.title')}
          description={t('apps.description')}
          actions={addAction}
        />
      )}

      {!scoped && (
        <section className="mb-5 flex flex-col gap-5 rounded-xl border border-brand-100 bg-brand-50 p-5 md:flex-row md:items-center dark:border-brand-500/20 dark:bg-brand-500/10">
          <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-white text-brand-600 dark:bg-ink-900 dark:text-brand-300">
            <Link2 className="size-6" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10.5px] font-semibold tracking-[0.14em] text-brand-600 uppercase dark:text-brand-300">{lang === 'ar' ? 'أدواتك' : 'Your toolkit'}</p>
            <h2 className="mt-1 text-[22px] font-bold tracking-tight text-ink-900 dark:text-white">{lang === 'ar' ? 'كل اللي محتاجه، في مساحة عمل واحدة.' : 'Everything you need, in one workspace.'}</h2>
            <p className="mt-1 text-xs text-ink-600 dark:text-ink-400">{lang === 'ar' ? 'اربط مرة واحدة، وتحكم في الوصول لكل مساحة لوحدها.' : 'Connect once, then control access independently for each Space.'}</p>
          </div>
          <div className="flex gap-8 md:border-s md:border-brand-200 md:ps-8 dark:md:border-brand-500/30">
            <div>
              <p className="text-3xl font-bold text-brand-600 dark:text-brand-300">{String(apps.length).padStart(2, '0')}</p>
              <p className="mt-1 text-xs font-medium text-ink-700 dark:text-ink-300">{lang === 'ar' ? 'تطبيقات متصلة' : 'Apps connected'}</p>
            </div>
            <div className="md:border-s md:border-brand-200 md:ps-8 dark:md:border-brand-500/30">
              <p className="text-3xl font-bold text-brand-600 dark:text-brand-300">{String(new Set(apps.map((a) => a.workspace_id)).size).padStart(2, '0')}</p>
              <p className="mt-1 text-xs font-medium text-ink-700 dark:text-ink-300">{lang === 'ar' ? 'مساحات بتستخدم تطبيقات' : 'Spaces using apps'}</p>
            </div>
          </div>
        </section>
      )}

      {error && (
        <div className="mb-5">
          <Alert
            tone="error"
            title="Failed to load apps"
            action={
              <Button size="sm" variant="secondary" icon={RefreshCw} onClick={fetchApps}>
                Retry
              </Button>
            }
          >
            {error}
          </Alert>
        </div>
      )}

      {/* Search and Info Banner */}
      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <h2 className="text-[22px] font-bold tracking-tight text-ink-900 dark:text-white">{lang === 'ar' ? 'تكاملاتك' : 'Your integrations'}</h2>
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={t('apps.search')}
          className="md:w-80"
          aria-label={t('apps.search')}
        />

      </div>

      {loading ? (
        <div className="flex min-h-48 items-center justify-center rounded-2xl border border-ink-100 bg-white/50 p-8 dark:border-ink-800 dark:bg-ink-900/50">
          <Spinner className="size-6 text-brand-500" />
          <span className="ms-2 text-sm text-ink-500">Loading connected apps…</span>
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Plug}
          title={apps.length === 0 ? 'No apps connected yet' : 'No apps match your search'}
          description={
            apps.length === 0
              ? 'Connect your favorite web tools like Gmail, GitHub, Notion, or Google Drive.'
              : 'Try searching with a different application name or domain.'
          }
          action={
            apps.length === 0 && canAddApps ? (
              <Button
                icon={Plus}
                onClick={() => {
                  setPresetData(null);
                  setAddOpen(true);
                }}
              >
                Connect First App
              </Button>
            ) : null
          }
        />
      ) : scoped || q ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
          {filtered.map((s) => (
            <ShortcutCard
              key={s.id}
              shortcut={s}
              showSpace={!scoped}
              readOnly={!canWriteInSpace(s.workspace_id)}
              workspaceName={spaceMap.get(s.workspace_id)}
              onOpenViewer={(app) => setViewerApp(app)}
              onEdit={
                canWriteInSpace(s.workspace_id)
                  ? (app) => setEditingApp(app)
                  : undefined
              }
              onDelete={
                canWriteInSpace(s.workspace_id)
                  ? (app) => handleDeleteApp(app.id)
                  : undefined
              }
            />
          ))}
        </div>
      ) : (
        <div className="space-y-8">
          {workspaces.map((w) => {
            const list = filtered.filter((s) => s.workspace_id === w.id);
            if (!list.length) return null;
            return (
              <section key={w.id}>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="flex items-center gap-2.5 text-[15px] font-semibold text-ink-900 dark:text-white">
                    <WorkspaceIcon workspace={w} size="xs" /> {w.name}
                    <span className="text-xs font-normal text-ink-400">
                      ({list.length} {list.length === 1 ? 'app' : 'apps'})
                    </span>
                  </h2>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                  {list.map((s) => (
                    <ShortcutCard
                      key={s.id}
                      shortcut={s}
                      readOnly={!canWriteInSpace(s.workspace_id)}
                      workspaceName={w.name}
                      onOpenViewer={(app) => setViewerApp(app)}
                      onEdit={
                        canWriteInSpace(s.workspace_id)
                          ? (app) => setEditingApp(app)
                          : undefined
                      }
                      onDelete={
                        canWriteInSpace(s.workspace_id)
                          ? (app) => handleDeleteApp(app.id)
                          : undefined
                      }
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {canAddApps && (
        <section className="mt-8">
          <h2 className="mb-3 text-[22px] font-bold tracking-tight text-ink-900 dark:text-white">{lang === 'ar' ? 'اكتشف تطبيقات' : 'Discover apps'}</h2>
          <SuggestedAppsBar
            spaceType={workspace?.type}
            existingApps={apps}
            onSelectSuggestion={handleSelectSuggestion}
          />
        </section>
      )}

      <div className="mt-6 flex items-start gap-3 rounded-xl border border-[#cfe9de] bg-[#e8f5ef] px-4 py-3 text-xs text-[#1d5c4b] dark:border-mint-500/20 dark:bg-mint-500/10 dark:text-mint-200">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        <span>
          <span className="block text-[13px] font-semibold">{readOnlySpace ? (lang === 'ar' ? 'التطبيقات المشتركة' : 'Shared apps') : (lang === 'ar' ? 'إنت المتحكم' : 'You’re in control')}</span>
          {readOnlySpace
            ? (lang === 'ar'
              ? 'تظهر اختصارات التطبيقات للعرض فقط. بيانات الحسابات والتنبيهات الشخصية تظل خاصة.'
              : 'App shortcuts are shown for viewing only. Personal account data and notifications stay private.')
            : (lang === 'ar'
              ? 'اضغط على أي تطبيق ليفتح في نافذة داخل الموقع. Gmail وGitHub وGoogle Drive تعرض بياناتك وتنبيهاتك الحقيقية بعد ربط الحساب (قراءة فقط).'
              : 'Click any app to open it in a window here. Gmail, GitHub and Google Drive show your real data and notifications once connected (read-only).')}
        </span>
      </div>

      {/* Add App Modal */}
      <AddAppModal
        open={addOpen && canAddApps}
        workspaceId={
          scoped && canWriteInSpace(workspaceId)
            ? workspaceId
            : writableWorkspaces[0]?.id || workspaceId
        }
        workspaces={writableWorkspaces}
        initialData={presetData}
        onClose={() => {
          setAddOpen(false);
          setPresetData(null);
        }}
        onSave={handleCreateApp}
      />

      {/* Edit App Modal */}
      {editingApp && canWriteInSpace(editingApp.workspace_id) && (
        <EditAppModal
          open={Boolean(editingApp)}
          app={editingApp}
          workspaces={workspaces}
          onClose={() => setEditingApp(null)}
          onUpdate={handleUpdateApp}
          onDelete={handleDeleteApp}
        />
      )}

      {/* Connect Account Integrations Modal */}
      <ConnectRealAccountModal open={connectModalOpen} onClose={() => setConnectModalOpen(false)} />

      {/* In-App Floating Mini-Window right inside the site */}
      {viewerApp && (
        <InAppMiniWindow
          app={viewerApp}
          workspaceName={spaceMap.get(viewerApp?.workspace_id)}
          onClose={() => setViewerApp(null)}
        />
      )}
    </div>
  );
}
