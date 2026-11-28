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

  const spaceMap = useMemo(() => {
    return new Map(workspaces.map((w) => [w.id, w.name]));
  }, [workspaces]);

  const fetchApps = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError(null);
    try {
      const res =
        scoped && workspaceId
          ? await getAppsForWorkspace(workspaceId, user.id)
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

  const addAction = (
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
  );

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

      {/* Suggested Apps Bar */}
      <SuggestedAppsBar
        spaceType={workspace?.type}
        existingApps={apps}
        onSelectSuggestion={handleSelectSuggestion}
      />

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
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder={t('apps.search')}
          className="md:w-80"
          aria-label={t('apps.search')}
        />

        <div className="flex items-center gap-2 rounded-2xl border border-sky-100 bg-sky-50/70 px-4 py-2 text-xs text-sky-900 dark:border-sky-900/40 dark:bg-sky-950/20 dark:text-sky-200">
          <ShieldCheck className="size-4 shrink-0 text-sky-600 dark:text-sky-400" />
          <span>
            {lang === 'ar'
              ? 'اضغط على أي تطبيق ليفتح في نافذة داخل الموقع. Gmail وGitHub وGoogle Drive تعرض بياناتك وتنبيهاتك الحقيقية بعد ربط الحساب (قراءة فقط).'
              : 'Click any app to open it in a window here. Gmail, GitHub and Google Drive show your real data and notifications once connected (read-only).'}
          </span>
        </div>
      </div>

      {loading ? (
        <div className="flex min-h-48 items-center justify-center rounded-3xl border border-ink-100 bg-white/50 p-8 dark:border-ink-800 dark:bg-ink-900/50">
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
            apps.length === 0 ? (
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
              workspaceName={spaceMap.get(s.workspace_id)}
              onOpenViewer={(app) => setViewerApp(app)}
              onEdit={(app) => setEditingApp(app)}
              onDelete={(app) => handleDeleteApp(app.id)}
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
                  <h2 className="flex items-center gap-2.5 text-base font-semibold text-ink-900 dark:text-white">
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
                      workspaceName={w.name}
                      onOpenViewer={(app) => setViewerApp(app)}
                      onEdit={(app) => setEditingApp(app)}
                      onDelete={(app) => handleDeleteApp(app.id)}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Add App Modal */}
      <AddAppModal
        open={addOpen}
        workspaceId={workspaceId || workspaces[0]?.id}
        workspaces={workspaces}
        initialData={presetData}
        onClose={() => {
          setAddOpen(false);
          setPresetData(null);
        }}
        onSave={handleCreateApp}
      />

      {/* Edit App Modal */}
      {editingApp && (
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
