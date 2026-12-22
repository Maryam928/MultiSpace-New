import { useEffect, useState } from 'react';
import Skeleton from '../components/ui/Skeleton';
import { Link, useNavigate } from 'react-router-dom';
import { Check, ArrowRight, Braces, Plus, Plug, CalendarDays } from 'lucide-react';
import { getAccent } from '../lib/constants';
import { cn } from '../utils/cn';
import CountUp from '../components/ui/CountUp';
import Card, { CardHeader } from '../components/ui/Card';
import SpaceScene from '../features/workspaces/components/SpaceScene';
import Button from '../components/ui/Button';
import TaskDetailsModal from '../features/tasks/components/TaskDetailsModal';
import TaskModal from '../features/tasks/components/TaskModal';
import DeleteTaskModal from '../features/tasks/components/DeleteTaskModal';
import { getTasksForWorkspace, updateTask, softDeleteTask, restoreTask, friendlyTaskError, taskErrorMessage } from '../services/tasks.service';
import { useToast } from '../contexts/ToastContext';
import FileTypeIcon from '../features/files/components/FileTypeIcon';
import ShortcutCard from '../features/shortcuts/components/ShortcutCard';
import InAppMiniWindow from '../features/shortcuts/components/InAppMiniWindow';
import ProjectCard from '../features/codeVault/components/ProjectCard';
import { TaskStatusChart } from '../features/resources/components/ResourceCharts';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { useLiveTasks } from '../features/tasks/useLiveTasks';
import { useAuth } from '../contexts/AuthContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { getFilesForWorkspace } from '../services/files.service';
import { ensureHiddenLoaded, withoutTrashed } from '../services/hiddenItems.service';
import { getAppsForWorkspace } from '../services/connectedApps.service';
import { getProjectsForWorkspace } from '../services/codeVault.service';
import { formatBytes, formatMinutes } from '../utils/format';
import { canViewSpaceContent } from '../lib/spaceViewPermissions';
import { useT } from '../contexts/LanguageContext';

function SeeAll({ to, children }) {
  const { t } = useT();
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-1 text-sm font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-300"
    >
      {children ?? t('overview.seeAll')} <ArrowRight className="size-4 rtl:rotate-180" />
    </Link>
  );
}

export default function SpaceOverviewPage() {
  const { t } = useT();
  const { workspace } = useSpaceScope();
  const { user } = useAuth();
  const { getUsageFor, workspaces, refreshWorkspaces } = useWorkspaces();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [selectedTask, setSelectedTask] = useState(null);
  const [selectedApp, setSelectedApp] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [files, setFiles] = useState([]);
  const [apps, setApps] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editingTask, setEditingTask] = useState(null);
  const [deletingTask, setDeletingTask] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const base = `/app/w/${workspace?.id}`;
  const canViewTasks = canViewSpaceContent(workspace, 'tasks');
  const canViewFiles = canViewSpaceContent(workspace, 'files');
  const canViewApps = canViewSpaceContent(workspace, 'connected_apps');
  const canViewCode = canViewSpaceContent(workspace, 'code_vault');

  // Load real independent data for this specific space
  useEffect(() => {
    let active = true;
    if (!workspace?.id || !user?.id) {
      setLoading(false);
      return;
    }

    setLoading(true);

    const loadSpaceData = async () => {
      try {
        await ensureHiddenLoaded(user.id);
        const [tasksRes, filesRes, appsRes, projectsRes] = await Promise.all([
          canViewTasks ? getTasksForWorkspace(workspace.id, user.id) : Promise.resolve({ data: [] }),
          canViewFiles ? getFilesForWorkspace(workspace.id, user.id) : Promise.resolve({ data: [] }),
          canViewApps ? getAppsForWorkspace(workspace.id) : Promise.resolve({ data: [] }),
          canViewCode && workspace.type === 'coding'
            ? getProjectsForWorkspace(workspace.id, user.id)
            : Promise.resolve({ data: [] }),
        ]);

        if (active) {
          setTasks(withoutTrashed('task', tasksRes.data));
          // Normalize file shape if necessary
          setFiles(
            withoutTrashed('file', filesRes.data).map((f) => ({
              ...f,
              name: f.file_name || f.name,
              size_bytes: f.file_size !== undefined ? f.file_size : f.size_bytes || 0,
            })),
          );
          // Normalize app shortcut shape if necessary
          setApps(
            (appsRes.data || []).map((a) => ({
              ...a,
              name: a.app_name || a.name,
              url: a.app_url || a.url,
            })),
          );
          setProjects(projectsRes.data || []);
        }
      } catch (err) {
        console.error('Failed to load space overview data:', err);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadSpaceData();

    return () => {
      active = false;
    };
  }, [workspace?.id, workspace?.type, user?.id, reloadKey, canViewTasks, canViewFiles, canViewApps, canViewCode]);

  useEffect(() => {
    const onSharedVisibilityChange = (event) => {
      const detail = event.detail || {};
      if (detail.kind === 'task' && detail.hidden) {
        setSelectedTask((current) => current?.id === detail.id ? null : current);
        setEditingTask((current) => current?.id === detail.id ? null : current);
        setDeletingTask((current) => current?.id === detail.id ? null : current);
      }
      if (detail.kind === 'space' && detail.id === workspace?.id && detail.hidden) {
        setSelectedTask(null);
        setEditingTask(null);
        setDeletingTask(null);
      }
      if (detail.workspaceId === workspace?.id || detail.kind === 'space' && detail.id === workspace?.id) {
        setReloadKey((key) => key + 1);
      }
    };
    window.addEventListener('ms:shared-visibility-changed', onSharedVisibilityChange);
    return () => window.removeEventListener('ms:shared-visibility-changed', onSharedVisibilityChange);
  }, [workspace?.id]);

  useLiveTasks({ workspaceId: workspace?.id || null, setTasks, setSelected: setSelectedTask });

  if (!workspace) return null;

  // Task actions from the details dialog (same services the Tasks tab uses).
  const isReadOnly = workspace.my_role === 'viewer' || Boolean(workspace.is_readonly);
  const reload = async () => {
    setReloadKey((k) => k + 1);
    await refreshWorkspaces(true);
  };
  const handleToggleDone = async (task) => {
    if (!user?.id || !task) return;
    const nextStatus = task.status === 'done' ? 'todo' : 'done';
    const { error: apiErr } = await updateTask(task.id, user.id, { status: nextStatus });
    if (apiErr) {
      toast({ title: t('ui.failed_to_update_task'), description: taskErrorMessage(apiErr, t), type: 'error' });
      return;
    }
    setSelectedTask(null);
    await reload();
    toast({ title: t(nextStatus === 'done' ? 'overview.taskCompleted' : 'overview.taskReopened'), type: 'success' });
  };
  const handleSaveTask = async (data, initialTask) => {
    if (!user?.id || !initialTask) return { error: new Error(t('ui.not_signed_in')) };
    const { data: updated, error: apiErr } = await updateTask(initialTask.id, user.id, {
      title: data.title,
      description: data.description,
      status: data.status,
      priority: data.priority,
      estimatedMinutes: data.estimatedMinutes,
      estimateDelta: data.estimateDelta,
      originalEstimatedMinutes: (initialTask.focus_seconds || 0) === 0 ? data.estimatedMinutes : undefined,
      deadline: data.deadline,
      arrivalAt: data.arrivalAt,
      assigneeIds: data.assigneeIds,
      myAssignment: data.myAssignment,
      base: data.base,
      overwrite: data.overwrite,
    });
    if (apiErr) {
      const friendly = friendlyTaskError(apiErr);
      toast({ title: t('ui.could_not_update_task'), description: taskErrorMessage(friendly, t), type: 'error' });
      return { error: friendly, reported: true };
    }
    await reload();
    toast({ title: t('ui.task_updated'), description: t('tasks.toast.updatedHint', { title: updated.title }), type: 'success' });
    return { data: updated, error: null };
  };
  const handleConfirmDelete = async (task) => {
    if (!user?.id || !task) return { error: new Error(t('ui.missing_task')) };
    const { error: apiErr, shared } = await softDeleteTask(task, user.id);
    if (apiErr) {
      toast({ title: t('ui.failed_to_delete_task'), description: apiErr.message, type: 'error' });
      return { error: apiErr };
    }
    setSelectedTask(null);
    await reload();
    toast({
      title: t('ui.task_moved_to_trash'),
      description: shared
        ? t('tasks.toast.trashedShared', { title: task.title })
        : t('tasks.toast.trashedPersonal', { title: task.title }),
      type: 'info',
      action: {
        label: t('ui.undo'),
        onClick: async () => {
          const { error: restoreError } = await restoreTask(task.id, user.id);
          if (restoreError) {
            toast({ title: t('ui.could_not_restore_task'), description: restoreError.message, type: 'error' });
            return;
          }
          await reload();
          toast({ title: t('ui.task_restored'), type: 'success' });
        },
      },
    });
    return { error: null };
  };

  const ctxUsage = getUsageFor ? getUsageFor(workspace.id) : null;
  const activeTasks = tasks.filter((t) => t.status !== 'cancelled');
  const now = new Date();
  const usage = loading
    ? ctxUsage || {
        tasks_total: 0,
        todo: 0,
        in_progress: 0,
        done: 0,
        cancelled: 0,
        planned_minutes: 0,
        completed_minutes: 0,
        files_count: 0,
        files_bytes: 0,
        vault_bytes: 0,
        overdue: 0,
      }
    : {
        tasks_total: tasks.length,
        todo: tasks.filter((t) => t.status === 'todo').length,
        in_progress: tasks.filter((t) => t.status === 'in_progress').length,
        done: tasks.filter((t) => t.status === 'done').length,
        cancelled: tasks.filter((t) => t.status === 'cancelled').length,
        planned_minutes: activeTasks.reduce((s, t) => s + (t.estimated_minutes || 0), 0),
        completed_minutes: tasks
          .filter((t) => t.status === 'done')
          .reduce((s, t) => s + (t.estimated_minutes || 0), 0),
        files_count: files.length,
        files_bytes: files.reduce((s, f) => s + (f.size_bytes ?? f.file_size ?? 0), 0),
        vault_bytes: ctxUsage?.vault_bytes || 0,
        overdue: tasks.filter(
          (t) =>
            (t.deadline || t.due_at) &&
            t.status !== 'done' &&
            t.status !== 'cancelled' &&
            new Date(t.deadline || t.due_at) < now,
        ).length,
      };

  const openTasks = tasks
    .filter((t) => t.status === 'todo' || t.status === 'in_progress')
    .sort((a, b) => (a.priority || 3) - (b.priority || 3))
    .slice(0, 5);

  const recentFiles = files.slice(0, 4);
  const topApps = apps.slice(0, 4);

  const accent = getAccent(workspace.color);
  const activeTotal = Math.max(0, usage.tasks_total - (usage.cancelled || 0));
  const readiness = activeTotal ? Math.round((usage.done / activeTotal) * 100) : 0;
  const nextDue = tasks
    .filter((t) => (t.deadline || t.due_at) && t.status !== 'done' && t.status !== 'cancelled')
    .sort((a, b) => new Date(a.deadline || a.due_at) - new Date(b.deadline || b.due_at))[0];
  const upcoming = tasks
    .filter((t) => t.status !== 'cancelled')
    .sort((a, b) => (a.status === 'done') - (b.status === 'done') || (a.priority || 3) - (b.priority || 3))
    .slice(0, 5);
  const STATUS_CHIP = {
    todo: 'bg-peach-50 text-peach-700 dark:bg-peach-500/15 dark:text-peach-300',
    in_progress: 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200',
    done: 'bg-[#e8f5ef] text-[#247761] dark:bg-mint-500/15 dark:text-mint-300',
  };
  const STATUS_LABEL = { todo: t('tasks.status.todo'), in_progress: t('tasks.status.in_progress'), done: t('tasks.status.done') };
  const dateText = (d) => {
    if (!d) return '—';
    const x = new Date(d);
    return x.toDateString() === new Date().toDateString() ? t('overview.today') : x.toLocaleDateString(document.documentElement.lang === 'ar' ? 'ar-u-nu-latn' : undefined, { month: 'short', day: 'numeric' });
  };

  return (
    <div className="space-y-5">
      {/* Stats strip (Figma) */}
      {(canViewTasks || canViewFiles) && <section className="grid grid-cols-2 rounded-xl border border-ink-200 bg-white px-1 py-4 md:grid-cols-4 dark:border-ink-800 dark:bg-ink-900">
        {[
          ...(canViewTasks ? [
            { value: usage.todo + usage.in_progress, label: t('overview.openTasks', { n: usage.overdue }) },
            { value: usage.done, label: t('overview.completed', { n: usage.tasks_total }) },
            { value: formatMinutes(usage.planned_minutes), label: t('overview.timeLoad', { done: formatMinutes(usage.completed_minutes) }) },
          ] : []),
          ...(canViewFiles ? [{ value: formatBytes(usage.files_bytes + usage.vault_bytes), label: t('overview.storage', { n: usage.files_count }) }] : []),
        ].map((item, i) => (
          <div key={item.label} className={i > 0 ? 'px-4 py-1 md:border-s md:border-ink-200 md:dark:border-ink-800' : 'px-4 py-1'}>
            <p className="text-2xl font-semibold tracking-tight text-ink-900 dark:text-white"><CountUp value={item.value} /></p>
            <p className="mt-1 text-xs text-ink-600 dark:text-ink-400">{item.label}</p>
          </div>
        ))}
      </section>}

      {loading ? (
        <Skeleton variant="page" label={t('ui.loading_space_overview')} />
      ) : (
        <>
          {canViewTasks && <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)]">
            {/* Featured progress card */}
            <section className="flex flex-col gap-5 rounded-xl border border-brand-100 bg-brand-50 p-5 sm:flex-row dark:border-brand-500/20 dark:bg-brand-500/10">
              <div className="min-w-0 flex-1">
                <span className="inline-block rounded-md bg-white/70 px-2 py-1 text-[11px] font-semibold text-brand-700 dark:bg-ink-900/50 dark:text-brand-200">{t('ui.space_progress')}</span>
                <h2 className="mt-3 text-[26px] leading-tight font-bold tracking-tight text-ink-900 dark:text-white">{workspace.name}</h2>
                <p className="mt-1 line-clamp-2 text-[13px] text-ink-600 dark:text-ink-300">{workspace.description || t('overview.descFallback')}</p>
                <div className="mt-6 flex justify-between text-xs text-ink-700 dark:text-ink-300">
                  <span>{t('ui.completion')}</span>
                  <span className="font-semibold text-brand-700 dark:text-brand-200">{readiness}%</span>
                </div>
                <div className="mt-2 h-1.5 rounded-full bg-white dark:bg-ink-800"><div className="ms-fill h-1.5 rounded-full bg-brand-600" style={{ width: `${readiness}%` }} /></div>
                <p className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-brand-700 dark:text-brand-200">
                  <CalendarDays className="size-3.5" />
                  {nextDue ? t('overview.nextDue', { title: nextDue.title, date: dateText(nextDue.deadline || nextDue.due_at) }) : t('overview.noDeadlines')}
                </p>
              </div>
              {/* The space's icon, drawn and animated in its colour, straight on the card. */}
              <div className="relative hidden h-[130px] w-[300px] shrink-0 self-center sm:block" aria-hidden="true">
                <SpaceScene icon={workspace.icon} hex={accent.hex} animated bare />
              </div>
            </section>
            <TaskStatusChart usage={usage} height={170} plainIcon />
          </div>}

          {(canViewTasks || canViewFiles) && <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)]">
            {/* Upcoming tasks */}
            {canViewTasks && <section className="rounded-xl border border-ink-200 bg-white p-5 dark:border-ink-800 dark:bg-ink-900">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-xl font-semibold tracking-tight text-ink-900 dark:text-white">{t('ui.upcoming_tasks')}</h2>
                  <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-400">{t('overview.nextSteps', { space: workspace.name })}</p>
                </div>
                <SeeAll to={`${base}/tasks`}>{t('ui.view_all')}</SeeAll>
              </div>
              {upcoming.length ? (
                <ul className="ms-stagger mt-3 divide-y divide-ink-100 border-t border-ink-100 dark:divide-ink-800 dark:border-ink-800">
                  {upcoming.map((task) => (
                    <li key={task.id}>
                      <button type="button" onClick={() => setSelectedTask(task)} className="flex w-full items-center gap-3 py-3.5 text-start transition hover:bg-ink-50 dark:hover:bg-ink-850">
                        <span className={cn('grid size-4 shrink-0 place-items-center rounded-full border', task.status === 'done' ? 'border-[#247761] text-[#247761]' : 'border-ink-300 dark:border-ink-600')}>
                          {task.status === 'done' && <Check className="size-2.5 stroke-[2.5]" aria-hidden="true" />}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm text-ink-900 dark:text-white">{task.title}</span>
                        <span className={cn('rounded-md px-2 py-0.5 text-[10px] font-medium', STATUS_CHIP[task.status] || STATUS_CHIP.todo)}>{STATUS_LABEL[task.status] || task.status}</span>
                        <span className="w-16 text-end text-xs text-ink-600 dark:text-ink-400">{dateText(task.deadline || task.due_at)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-8 text-center text-sm text-ink-500 dark:text-ink-400">{t('ui.no_tasks_in_this_space_yet')}</p>
              )}
              <Button variant="secondary" icon={Plus} className="mt-3" disabled={isReadOnly} title={isReadOnly ? t('overview.viewOnly') : undefined} onClick={() => navigate(`${base}/tasks`, { state: { quickAddTask: true } })}>
                {t('ui.add_task')}
              </Button>
            </section>}

            {/* Recent activity: latest files */}
            {canViewFiles && <section className="rounded-xl border border-ink-200 bg-white p-5 dark:border-ink-800 dark:bg-ink-900">
              <h2 className="text-xl font-semibold tracking-tight text-ink-900 dark:text-white">{t('ui.recent_files')}</h2>
              <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-400">{t('overview.latestUploads', { space: workspace.name })}</p>
              {recentFiles.length ? (
                <ul className="ms-stagger mt-3 divide-y divide-ink-100 dark:divide-ink-800">
                  {recentFiles.map((f) => (
                    <li key={f.id} className="flex items-center gap-3 py-3">
                      <FileTypeIcon mime={f.mime_type} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-ink-900 dark:text-white">{f.name || f.title || f.file_name}</span>
                        <span className="block text-[11px] text-ink-500">{formatBytes(f.size_bytes || f.file_size || 0)}</span>
                      </span>
                      <span className="text-[11px] text-ink-500">{dateText(f.created_at)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-8 text-center text-sm text-ink-500 dark:text-ink-400">{t('ui.no_files_uploaded_yet')}</p>
              )}
              <SeeAll to={`${base}/files`}>{t('ui.see_all_files')}</SeeAll>
            </section>}
          </div>}

          {/* Coding Space: Code Vault Projects */}
          {canViewCode && workspace.type === 'coding' && (
            <Card>
              <CardHeader
                title="Code Vault"
                subtitle={t('ui.repositories_and_projects_in_this_coding_space')}
                icon={Braces}
                action={<SeeAll to={`${base}/vault`}>{t('ui.open_vault')}</SeeAll>}
              />
              {projects.length > 0 ? (
                <div className="grid gap-3 md:grid-cols-3">
                  {projects.map((p) => (
                    <ProjectCard
                      key={p.id}
                      project={{
                        ...p,
                        name: p.project_name || p.name,
                      }}
                      active={false}
                      onSelect={() => navigate(`${base}/vault?project=${p.id}`)}
                    />
                  ))}
                </div>
              ) : (
                <div className="py-4 text-center">
                  <p className="text-sm text-ink-500 dark:text-ink-400">
                    {t('ui.no_code_projects_in_this_space_yet')}
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Plus}
                    className="mt-3"
                    onClick={() => navigate(`${base}/vault`)}
                  >
                    {t('ui.open_code_vault')}
                  </Button>
                </div>
              )}
            </Card>
          )}

          {/* Files & Connected Apps Grid */}
          {canViewApps && <div>
            {/* Connected Apps Card */}
            <Card>
              <CardHeader
                title={t('ui.connected_apps')}
                icon={Plug}
                action={<SeeAll to={`${base}/apps`} />}
              />
              {topApps.length ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {topApps.map((s) => (
                    <ShortcutCard
                      key={s.id}
                      shortcut={s}
                      readOnly={isReadOnly}
                      workspaceName={workspace?.name}
                      onOpenViewer={(app) => setSelectedApp(app)}
                    />
                  ))}
                </div>
              ) : (
                <div className="py-3 text-center">
                  <p className="text-sm text-ink-500 dark:text-ink-400">
                    {t('ui.no_app_shortcuts_connected_yet')}
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-2"
                    disabled={isReadOnly}
                    title={isReadOnly ? t('overview.viewOnly') : undefined}
                    onClick={() => navigate(`${base}/apps`)}
                  >
                    {t('ui.connect_an_app')}
                  </Button>
                </div>
              )}
            </Card>
          </div>}
        </>
      )}

      {selectedTask && (
        <TaskDetailsModal
          task={selectedTask}
          onClose={() => setSelectedTask(null)}
          onTaskUpdated={(u) => { setTasks((prev) => prev.map((x) => (x.id === u.id ? u : x))); setSelectedTask(u); refreshWorkspaces(true); }}
          onMarkDone={!isReadOnly ? () => handleToggleDone(selectedTask) : undefined}
          onEdit={!isReadOnly ? (task) => { setSelectedTask(null); setEditingTask(task); } : undefined}
          onDelete={!isReadOnly ? () => { const task = selectedTask; setSelectedTask(null); setDeletingTask(task); } : undefined}
        />
      )}

      <TaskModal
        open={Boolean(editingTask)}
        initialTask={editingTask}
        workspaceId={workspace.id}
        workspaces={workspaces}
        onClose={() => setEditingTask(null)}
        onBack={() => { setSelectedTask(editingTask); setEditingTask(null); }}
        onSave={handleSaveTask}
      />

      <DeleteTaskModal
        open={Boolean(deletingTask)}
        task={deletingTask}
        onClose={() => setDeletingTask(null)}
        onConfirm={handleConfirmDelete}
      />

      {selectedApp && (
        <InAppMiniWindow
          app={selectedApp}
          workspaceName={workspace?.name}
          onClose={() => setSelectedApp(null)}
        />
      )}
    </div>
  );
}
