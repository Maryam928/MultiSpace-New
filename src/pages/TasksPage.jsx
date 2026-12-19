import { useEffect, useMemo, useState, useCallback } from 'react';
import Skeleton from '../components/ui/Skeleton';
import { useLocation, useNavigate } from 'react-router-dom';
import { Plus, ListTodo, RefreshCw, Sparkles, Trash2, CheckCircle2 } from 'lucide-react';
import CountUp from '../components/ui/CountUp';
import PageHeader from '../components/ui/PageHeader';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import Alert from '../components/ui/Alert';
import SegmentedControl from '../components/ui/SegmentedControl';
import TaskFilters from '../features/tasks/components/TaskFilters';
import TaskList from '../features/tasks/components/TaskList';
import TaskTable from '../features/tasks/components/TaskTable';
import KanbanBoard from '../features/tasks/components/KanbanBoard';
import TaskCalendar from '../features/tasks/components/TaskCalendar';
import TaskDetailsModal from '../features/tasks/components/TaskDetailsModal';
import TaskModal from '../features/tasks/components/TaskModal';
import DeleteTaskModal from '../features/tasks/components/DeleteTaskModal';
import { ensureHiddenLoaded, withoutTrashed } from '../services/hiddenItems.service';
import TrashBinModal from '../features/files/components/TrashBinModal';
import SmartPlanner from '../features/scheduler/components/SmartPlanner';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { useLiveTasks } from '../features/tasks/useLiveTasks';
import { useAuth } from '../contexts/AuthContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { withoutSpaces } from '../lib/spacePreferences';
import { useToast } from '../contexts/ToastContext';
import { useT } from '../contexts/LanguageContext';
import { workspaceChoiceLabel } from '../lib/workspaceLabels';
import {
  getTasksForWorkspace,
  getAllTasksForUser,
  createTask,
  updateTask,
  deleteTask,
  softDeleteTask,
  restoreTask,
  friendlyTaskError,
  taskErrorMessage,
  updateMyTaskAssignment,
} from '../services/tasks.service';
import { hasAssignees, isTaskAssignee, personalTaskView } from '../lib/taskAssignees';

const DEFAULT_FILTERS = { query: '', status: 'all', priority: 'all', sort: 'priority', space: 'all' };

function sortTasks(list, sort) {
  const far = 8.64e15;
  const copy = [...list];
  if (sort === 'priority') copy.sort((a, b) => a.priority - b.priority);
  if (sort === 'due') copy.sort((a, b) => new Date(a.deadline || a.due_at || far) - new Date(b.deadline || b.due_at || far));
  if (sort === 'duration') copy.sort((a, b) => (a.estimated_minutes || 0) - (b.estimated_minutes || 0));
  if (sort === 'title') copy.sort((a, b) => a.title.localeCompare(b.title));
  return copy;
}

/** Task Manager. Global at /app/tasks, or scoped to one space inside it. */
export default function TasksPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { workspaceId, workspace, scoped } = useSpaceScope();
  const { user } = useAuth();
  const { workspaces, getSpace, refreshWorkspaces, isolatedIds, planningExcludedIds } = useWorkspaces();
  const { toast } = useToast();
  const { t } = useT();

  // ?view=schedule opens the Schedule tab (used by schedule notifications).
  const [activeTab, setActiveTab] = useState(() =>
    new URLSearchParams(location.search).get('view') === 'schedule' ? 'scheduler' : 'tasks',
  ); // 'tasks' | 'scheduler'
  useEffect(() => {
    if (new URLSearchParams(location.search).get('view') === 'schedule') setActiveTab('scheduler');
  }, [location.search]);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [view, setView] = useState('board'); // 'board' | 'list' | 'table' | 'calendar'
  const [selected, setSelected] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [deletingTask, setDeletingTask] = useState(null);
  const [trashOpen, setTrashOpen] = useState(false);

  useEffect(() => {
    if (!location.state?.quickAddTask) return;
    if (scoped && !workspace) return;
    const readOnlyTarget = scoped && (workspace.my_role === 'viewer' || workspace.is_readonly);
    if (!readOnlyTarget) setCreateOpen(true);
    navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate, scoped, workspace]);

  const fetchTasks = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError(null);
    try {
      await ensureHiddenLoaded(user.id);
      const res = scoped && workspaceId
        ? await getTasksForWorkspace(workspaceId, user.id)
        : await getAllTasksForUser(user.id);

      if (res.error) {
        setError(res.error.message);
      } else {
        setTasks(withoutTrashed('task', res.data));
      }
    } catch (err) {
      setError(err.message || t('tasks.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [scoped, workspaceId, user?.id]);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  useEffect(() => {
    const onSharedVisibilityChange = (event) => {
      const detail = event.detail || {};
      if (detail.kind === 'task' && detail.hidden) {
        setSelected((current) => current?.id === detail.id ? null : current);
        setEditingTask((current) => current?.id === detail.id ? null : current);
        setDeletingTask((current) => current?.id === detail.id ? null : current);
      }
      if (detail.kind === 'space' && detail.hidden) {
        setSelected((current) => current?.workspace_id === detail.id ? null : current);
        setEditingTask((current) => current?.workspace_id === detail.id ? null : current);
        setDeletingTask((current) => current?.workspace_id === detail.id ? null : current);
      }
      if (!scoped || !detail.workspaceId || detail.workspaceId === workspaceId || detail.kind === 'space') {
        fetchTasks();
      }
    };
    window.addEventListener('ms:shared-visibility-changed', onSharedVisibilityChange);
    return () => window.removeEventListener('ms:shared-visibility-changed', onSharedVisibilityChange);
  }, [fetchTasks, scoped, workspaceId]);

  useEffect(() => {
    const onFocusUpdated = (e) => {
      const { taskId, task: updatedPatch, focus_seconds: nextFocusSeconds } = e.detail || {};
      if (!taskId) return;
      const patch = updatedPatch || (nextFocusSeconds !== undefined ? { focus_seconds: nextFocusSeconds } : null);
      if (!patch) return;
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
      );
      setSelected((prev) =>
        prev && prev.id === taskId ? { ...prev, ...patch } : prev,
      );
    };
    window.addEventListener('ms:task-focus-updated', onFocusUpdated);
    return () => window.removeEventListener('ms:task-focus-updated', onFocusUpdated);
  }, []);

  useLiveTasks({ workspaceId: scoped ? workspaceId : null, setTasks, setSelected });

  const canManageTask = (task) => {
    const taskSpace = task?.workspace_id ? getSpace(task.workspace_id) : null;
    if (!taskSpace || taskSpace.is_readonly) return false;
    if (taskSpace.my_role === 'owner') return true;
    if (taskSpace.my_role !== 'editor') return false;
    // The Space Task Manager is collaborative for Editors; the global view is
    // personal and is filtered to this user's own assignments below.
    return scoped || Boolean(personalTaskView(task, user?.id));
  };
  const taskManagerTasks = scoped
    // Inside a Space everyone sees every task, but a task assigned to me shows MY status,
    // exactly as on the global board.
    ? tasks.map((task) => (hasAssignees(task) ? personalTaskView(task, user?.id) || task : task))
    : tasks.flatMap((task) => {
        // Global view only: this person's isolated Spaces stay out (still full inside the Space).
        if (task?.workspace_id && isolatedIds.has(String(task.workspace_id))) return [];
        const taskSpace = task?.workspace_id ? getSpace(task.workspace_id) : null;
        if (!taskSpace || taskSpace.is_readonly || !['owner', 'editor'].includes(taskSpace.my_role)) return [];
        const personalTask = personalTaskView(task, user?.id);
        return personalTask ? [personalTask] : [];
      });
  const writableWorkspaces = workspaces.filter((space) => space.my_role && space.my_role !== 'viewer' && !space.is_readonly);

  const handleSaveTask = async (data, initialTask) => {
    if (initialTask) {
      if (!canManageTask(initialTask)) return { error: new Error(t('tasks.error.readOnly')) };
      // Edit existing task
      const { data: updated, error: apiErr } = await updateTask(initialTask.id, user.id, {
        title: data.title,
        description: data.description,
        status: data.status,
        priority: data.priority,
        estimatedMinutes: data.estimatedMinutes,
        originalEstimatedMinutes:
          (initialTask.focus_seconds || 0) === 0 ? data.estimatedMinutes : undefined,
        deadline: data.deadline,
        arrivalAt: data.arrivalAt,
        assigneeIds: data.assigneeIds,
        myAssignment: data.myAssignment,
        base: data.base,
        overwrite: data.overwrite,
      });

      if (apiErr) {
        const friendly = friendlyTaskError(apiErr);
        toast({ title: t('tasks.toast.updateFailed'), description: taskErrorMessage(apiErr, t), type: 'error' });
        return { error: friendly, reported: true };
      }

      setTasks((prev) => prev.map((t) => (t.id === initialTask.id ? updated : t)));
      refreshWorkspaces(true);
      toast({ title: t('tasks.toast.updated'), description: t('tasks.toast.updatedHint', { title: updated.title }), type: 'success' });
      return { data: updated, error: null };
    }

    // Create new task
    const targetSpace = scoped ? workspaceId : data.workspaceId;
    if (!targetSpace) {
      // Keep the window open and show the problem inside it.
      return { error: new Error(t('tasks.error.chooseSpace')) };
    }
    if (!canManageTask({ workspace_id: targetSpace })) {
      return { error: new Error(t('tasks.error.noCreate')) };
    }

    const { data: created, error: apiErr } = await createTask({
      userId: user.id,
      workspaceId: targetSpace,
      title: data.title,
      description: data.description,
      status: data.status,
      priority: data.priority,
      estimatedMinutes: data.estimatedMinutes,
      deadline: data.deadline,
      arrivalAt: data.arrivalAt,
      assigneeIds: data.assigneeIds,
      myAssignment: data.myAssignment,
      requestId: data.requestId,
    });

    if (apiErr) {
      const friendly = friendlyTaskError(apiErr);
      toast({ title: t('tasks.toast.createFailed'), description: taskErrorMessage(apiErr, t), type: 'error' });
      return { error: friendly, reported: true };
    }

    setTasks((prev) => [created, ...prev]);
    refreshWorkspaces(true);
    toast({ title: t('tasks.toast.created'), description: t('tasks.toast.createdHint', { title: created.title }), type: 'success' });
    return { data: created, error: null };
  };

  const handleToggleStatus = async (task) => {
    if (!canManageTask(task) || !isTaskAssignee(task, user?.id)) return;
    // Status is personal for every assigned task, including a single assignee.
    const shared = hasAssignees(task);
    const personal = shared ? personalTaskView(task, user.id) : null;
    if (shared && !personal) {
      toast({ title: t('tasks.assignees.saveError'), description: t('tasks.assignees.error.task_not_assignee'), type: 'error' });
      return;
    }
    const current = shared ? personal.status : task.status;
    const nextStatus = current === 'done' ? 'todo' : 'done';
    const { data: updated, error: apiErr } = shared
      ? await updateMyTaskAssignment(task.id, { status: nextStatus })
      : await updateTask(task.id, user.id, { status: nextStatus });

    if (apiErr) {
      toast({ title: t('tasks.toast.updateFailed'), description: taskErrorMessage(apiErr, t), type: 'error' });
    } else {
      setTasks((prev) => prev.map((x) => (x.id === task.id ? updated : x)));
      refreshWorkspaces(true);
      if (selected?.id === task.id) setSelected(null);
      toast({
        title: shared
          ? (nextStatus === 'done' ? t('tasks.assignees.myPartDone') : t('tasks.assignees.myPartReopened'))
          : t(updated.status === 'done' ? 'tasks.toast.completed' : 'tasks.toast.reopened'),
        type: 'success',
      });
    }
  };

  const handleConfirmDelete = async (task) => {
    if (!canManageTask(task)) return { error: new Error(t('tasks.error.readOnly')) };
    const { error: apiErr, shared } = await softDeleteTask(task, user.id);
    if (apiErr) {
      toast({ title: t('tasks.toast.deleteFailed'), description: apiErr.message, type: 'error' });
      return { error: apiErr };
    }

    setTasks((prev) => prev.filter((row) => row.id !== task.id));
    refreshWorkspaces(true);
    if (selected?.id === task.id) setSelected(null);
    toast({
      title: t('tasks.toast.trashed'),
      description: shared
        ? t('tasks.toast.trashedShared', { title: task.title })
        : t('tasks.toast.trashedPersonal', { title: task.title }),
      type: 'info',
      action: {
        label: t('common.undo'),
        onClick: async () => {
          const { error: restoreError } = await restoreTask(task.id, user.id);
          if (restoreError) {
            toast({ title: t('ui.could_not_restore_task'), description: restoreError.message, type: 'error' });
            return;
          }
          fetchTasks();
          refreshWorkspaces(true);
          toast({ title: t('tasks.toast.restored'), type: 'success' });
        },
      },
    });
    return { error: null };
  };

  const inSpace = scoped || filters.space === 'all'
    ? taskManagerTasks
    : taskManagerTasks.filter((t) => t.workspace_id === filters.space);

  const visible = useMemo(() => {
    const q = filters.query.trim().toLowerCase();
    const list = inSpace.filter(
      (t) =>
        (view === 'board' || filters.status === 'all' || t.status === filters.status) &&
        (filters.priority === 'all' || t.priority === Number(filters.priority)) &&
        (!q || `${t.title} ${t.description || ''}`.toLowerCase().includes(q)),
    );
    return sortTasks(list, filters.sort);
  }, [inSpace, filters, view]);

  const counts = {
    all: inSpace.length,
    todo: inSpace.filter((t) => t.status === 'todo').length,
    in_progress: inSpace.filter((t) => t.status === 'in_progress').length,
    done: inSpace.filter((t) => t.status === 'done').length,
    cancelled: inSpace.filter((t) => t.status === 'cancelled').length,
  };

  const isReadOnly = scoped && (!workspace || workspace.my_role === 'viewer' || workspace.is_readonly);
  const isViewerSpace = scoped && Boolean(workspace && (workspace.my_role === 'viewer' || workspace.is_readonly));
  const selectedTaskReadOnly = selected ? !canManageTask(selected) : true;
  const canCreateTask = scoped ? !isReadOnly : writableWorkspaces.length > 0;
  const canOpenTrash = !isReadOnly && (scoped || writableWorkspaces.length > 0);
  useEffect(() => {
    if (!canOpenTrash) setTrashOpen(false);
  }, [canOpenTrash]);
  useEffect(() => {
    if (!isViewerSpace) return;
    setCreateOpen(false);
    setEditingTask(null);
    setDeletingTask(null);
  }, [isViewerSpace]);

  const actions = (
    <>
      {canOpenTrash && (
        <Button
          variant="secondary"
          icon={Trash2}
          onClick={() => setTrashOpen(true)}
          className="h-10"
        >
          {t('files.trash') || 'Trash'}
        </Button>
      )}
      {canCreateTask && (
        <Button icon={Plus} onClick={() => setCreateOpen(true)} className="h-10 px-4">
          {t('tasks.add')}
        </Button>
      )}
    </>
  );

  return (
    <div className="space-y-6">
      {scoped ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-ink-900 dark:text-white">
              {workspace?.name} · {t('tab.tasks')}
            </h2>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              {t('tasks.scopedSubtitle')}
            </p>
          </div>
          <div className="flex min-w-0 flex-wrap gap-2">{actions}</div>
        </div>
      ) : (
        <PageHeader
          eyebrow={t('tasks.eyebrow')}
          title={t('tasks.title')}
          description={t('tasks.description')}
          actions={actions}
        />
      )}

      <section className="mb-4 grid grid-cols-2 rounded-xl border border-ink-200 bg-white px-1 py-4 md:grid-cols-4 dark:border-ink-800 dark:bg-ink-900">
        {[
          { value: counts.todo, label: t('tasks.status.todo') },
          { value: counts.in_progress, label: t('tasks.status.in_progress') },
          { value: counts.done, label: t('tasks.stat.completed') },
          { value: counts.cancelled, label: t('tasks.status.cancelled') },
        ].map((item, i) => (
          <div key={item.label} className={i > 0 ? 'px-4 py-1 md:border-s md:border-ink-200 md:dark:border-ink-800' : 'px-4 py-1'}>
            <p className="text-2xl font-semibold tracking-tight text-ink-900 dark:text-white"><CountUp value={item.value} /></p>
            <p className="mt-1 text-xs text-ink-600 dark:text-ink-400">{item.label}</p>
          </div>
        ))}
      </section>

      {/* Main Mode Switcher Pill */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          label={t('tasks.mode.label')}
          className="max-w-full overflow-x-auto"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { value: 'tasks', label: t('tasks.mode.tasks'), icon: ListTodo },
            { value: 'scheduler', label: t('tasks.mode.scheduler'), icon: Sparkles },
          ]}
        />
        <span className="text-xs text-ink-400 hidden sm:inline">
          {t('tasks.totalCount', { n: taskManagerTasks.length })}
        </span>
      </div>

      {error && (
        <div className="mb-5">
          <Alert
            tone="error"
            title={t('tasks.loadFailed')}
            action={
              <Button size="sm" variant="secondary" icon={RefreshCw} onClick={fetchTasks}>
                {t('common.retry')}
              </Button>
            }
          >
            {error}
          </Alert>
        </div>
      )}

      {/* Render View Depending on Active Tab */}
      {activeTab === 'scheduler' ? (
        <div className="space-y-6">
        <SmartPlanner
          tasks={scoped ? taskManagerTasks : withoutSpaces(taskManagerTasks, planningExcludedIds)}
          onTasksChange={setTasks}
          scoped={scoped}
          workspaceId={scoped ? workspaceId : null}
          workspaceName={scoped ? workspace?.name : ''}
          onSelectTask={setSelected}
        />
        </div>
      ) : (
        <>
          <div className="mb-5">
            <TaskFilters
              filters={filters}
              onChange={setFilters}
              counts={counts}
              view={view}
              onViewChange={setView}
              spaceOptions={
                scoped
                  ? null
                  : [
                      { value: 'all', label: t('tasks.filter.allSpaces') },
                      ...writableWorkspaces.map((w) => ({ value: w.id, label: workspaceChoiceLabel(w, t('invites.shared')) })),
                    ]
              }
            />
          </div>

          {loading ? (
            <Skeleton variant="list" rows={7} label={t('ui.loading_tasks')} />
          ) : visible.length === 0 ? (
            <EmptyState
              icon={ListTodo}
              title={t(taskManagerTasks.length === 0 ? 'tasks.emptyNone' : 'tasks.emptyNoMatch')}
              description={
                taskManagerTasks.length === 0
                  ? t('tasks.emptyNoneHint')
                  : t('tasks.emptyNoMatchHint')
              }
              action={
                  taskManagerTasks.length === 0 ? (
                  canCreateTask ? (
                    <Button icon={Plus} onClick={() => setCreateOpen(true)}>
                      {t('tasks.create')}
                    </Button>
                  ) : null
                ) : (
                  <Button variant="secondary" onClick={() => setFilters(DEFAULT_FILTERS)}>
                    {t('tasks.resetFilters')}
                  </Button>
                )
              }
            />
          ) : view === 'table' ? (
            <TaskTable
              tasks={visible}
              onSelect={setSelected}
              onEdit={!isReadOnly ? (t) => setEditingTask(t) : undefined}
              onDelete={!isReadOnly ? (task) => canManageTask(task) && setDeletingTask(task) : undefined}
              onToggleStatus={!isReadOnly ? handleToggleStatus : undefined}
              canToggleStatus={(task) => canManageTask(task) && isTaskAssignee(task, user?.id)}
              canEditTask={canManageTask}
              canDeleteTask={canManageTask}
              showSpace={!scoped}
              getSpace={getSpace}
            />
          ) : view === 'list' ? (
            <TaskList
              tasks={visible}
              onSelect={setSelected}
              showSpace={!scoped}
              getSpace={getSpace}
            />
          ) : view === 'calendar' ? (
            <TaskCalendar
              tasks={visible}
              onSelect={setSelected}
              showSpace={!scoped}
              getSpace={getSpace}
            />
          ) : (
            <KanbanBoard
              tasks={visible}
              onSelect={setSelected}
              onAdd={!isReadOnly ? () => setCreateOpen(true) : undefined}
              showSpace={!scoped}
              getSpace={getSpace}
            />
          )}
          {!loading && visible.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ink-200 bg-white px-4 py-3 text-xs text-ink-700 dark:border-ink-800 dark:bg-ink-900 dark:text-ink-300">
              <span className="inline-flex items-center gap-2"><CheckCircle2 className="size-4 text-[#247761]" />{t('tasks.footer.done', { n: counts.done })}</span>
              <span>{t('tasks.footer.showing', { n: visible.length })}{scoped ? '' : t('tasks.footer.across', { n: new Set(visible.map((task) => task.workspace_id)).size })}</span>
            </div>
          )}
        </>
      )}

          {/* Task Details Modal */}
          {selected && (
            <TaskDetailsModal
              task={selected}
              onClose={() => setSelected(null)}
              onTaskUpdated={(u) => { setTasks((prev) => prev.map((x) => (x.id === u.id ? u : x))); setSelected(u); refreshWorkspaces(true); }}
              onMarkDone={!selectedTaskReadOnly && isTaskAssignee(selected, user?.id) ? () => handleToggleStatus(selected) : undefined}
              onDelete={!selectedTaskReadOnly ? () => {
                const t = selected;
                setSelected(null);
                setDeletingTask(t);
              } : undefined}
              onEdit={!selectedTaskReadOnly ? (t) => {
                setSelected(null);
                setEditingTask(t);
              } : undefined}
            />
          )}

      {/* Create / Edit Task Modal */}
      <TaskModal
        open={createOpen || Boolean(editingTask)}
        initialTask={editingTask}
        workspaceId={scoped ? workspaceId : null}
        defaultWorkspaceId={!scoped && filters.space !== 'all' ? filters.space : null}
        workspaces={scoped ? workspaces : writableWorkspaces}
        onClose={() => {
          setCreateOpen(false);
          setEditingTask(null);
        }}
        onSave={handleSaveTask}
      />

      {/* Delete Confirmation Modal */}
      <DeleteTaskModal
        open={Boolean(deletingTask)}
        task={deletingTask}
        onClose={() => setDeletingTask(null)}
        onConfirm={handleConfirmDelete}
      />

      {/* Trash Bin Modal */}
      <TrashBinModal
        open={trashOpen && canOpenTrash}
        onClose={() => setTrashOpen(false)}
        onRestored={() => {
          fetchTasks();
          refreshWorkspaces(true);
        }}
      />
    </div>
  );
}
