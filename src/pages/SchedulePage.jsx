import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import Alert from '../components/ui/Alert';
import Button from '../components/ui/Button';
import PageHeader from '../components/ui/PageHeader';
import Skeleton from '../components/ui/Skeleton';
import SmartPlanner from '../features/scheduler/components/SmartPlanner';
import TaskDetailsModal from '../features/tasks/components/TaskDetailsModal';
import { useLiveTasks } from '../features/tasks/useLiveTasks';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { useAuth } from '../contexts/AuthContext';
import { useT } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { withoutSpaces } from '../lib/spacePreferences';
import { hasAssignees, isTaskAssignee, personalTaskView } from '../lib/taskAssignees';
import { ensureHiddenLoaded, withoutTrashed } from '../services/hiddenItems.service';
import { getAllTasksForUser, getTasksForWorkspace, taskErrorMessage, updateMyTaskAssignment, updateTask } from '../services/tasks.service';

/**
 * The schedule: "My plan" and "Events", each with its own address.
 * Global at /app/schedule(/events), or one Space's at /app/w/:workspaceId/scheduler(/events).
 */
export default function SchedulePage() {
  const { workspaceId, workspace, scoped } = useSpaceScope();
  const { section } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { getSpace, refreshWorkspaces, isolatedIds, planningExcludedIds } = useWorkspaces();
  const { toast } = useToast();
  const { t } = useT();
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(null);
  const [taskActions, setTaskActions] = useState(null);
  const base = scoped ? `/app/w/${workspaceId}/scheduler` : '/app/schedule';

  const fetchTasks = useCallback(async (isCurrent = () => true) => {
    if (!user?.id) return;
    setError(null);
    try {
      await ensureHiddenLoaded(user.id);
      const res = scoped ? await getTasksForWorkspace(workspaceId, user.id) : await getAllTasksForUser(user.id);
      if (!isCurrent()) return;
      if (res.error) setError(res.error.message);
      else setTasks(withoutTrashed('task', res.data));
    } catch (err) {
      if (isCurrent()) setError(err.message);
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [scoped, workspaceId, user?.id]);

  useEffect(() => {
    let active = true;
    const isCurrent = () => active;
    setLoading(true);
    fetchTasks(isCurrent);
    const onVisibility = (event) => {
      const d = event.detail || {};
      if (d.hidden) {
        setSelected((current) => (
          (d.kind === 'task' && current?.id === d.id) || (d.kind === 'space' && current?.workspace_id === d.id) ? null : current
        ));
      }
      if (!scoped || d.workspaceId === workspaceId || (d.kind === 'space' && d.id === workspaceId)) fetchTasks(isCurrent);
    };
    const onFocus = (event) => {
      const { taskId, task, focus_seconds: seconds } = event.detail || {};
      const patch = task || (seconds !== undefined ? { focus_seconds: seconds } : null);
      if (!taskId || !patch) return;
      setTasks((prev) => prev.map((row) => (row.id === taskId ? { ...row, ...patch } : row)));
      setSelected((prev) => (prev?.id === taskId ? { ...prev, ...patch } : prev));
    };
    window.addEventListener('ms:shared-visibility-changed', onVisibility);
    window.addEventListener('ms:task-focus-updated', onFocus);
    return () => {
      active = false;
      window.removeEventListener('ms:shared-visibility-changed', onVisibility);
      window.removeEventListener('ms:task-focus-updated', onFocus);
    };
  }, [fetchTasks, scoped, workspaceId]);

  useLiveTasks({ workspaceId: scoped ? workspaceId : null, setTasks, setSelected });

  // A Space shows everyone's tasks. The global schedule is this person's own, in Spaces
  // they can work in, leaving out isolated and suspended ones.
  const visibleTasks = useMemo(() => {
    if (scoped) return tasks;
    return withoutSpaces(tasks.flatMap((task) => {
      const space = task?.workspace_id ? getSpace(task.workspace_id) : null;
      if (!space || space.is_readonly || isolatedIds.has(String(task.workspace_id)) || !['owner', 'editor'].includes(space.my_role)) return [];
      const personal = personalTaskView(task, user?.id);
      return personal ? [personal] : [];
    }), planningExcludedIds);
  }, [scoped, tasks, getSpace, isolatedIds, planningExcludedIds, user?.id]);

  const isReadOnly = scoped && (!workspace || workspace.my_role === 'viewer' || workspace.is_readonly);
  const canChangeProgress = (task) => {
    const space = task?.workspace_id ? getSpace(task.workspace_id) : null;
    return Boolean(!isReadOnly && space && !space.is_readonly && space.my_role !== 'viewer' && isTaskAssignee(task, user?.id));
  };
  /** Hands the task, as the planner shows it, to one of the planner's own dialogs. */
  const runTaskAction = (action) => (taskActions && canChangeProgress(selected) ? () => {
    const task = visibleTasks.find((row) => row.id === selected.id) || selected;
    setSelected(null);
    action(task);
  } : undefined);
  const handleToggleDone = async (task) => {
    if (!canChangeProgress(task)) return;
    const shared = hasAssignees(task);
    const current = shared ? personalTaskView(task, user.id)?.status : task.status;
    const status = current === 'done' ? 'todo' : 'done';
    const { data: updated, error: saveError } = shared
      ? await updateMyTaskAssignment(task.id, { status })
      : await updateTask(task.id, user.id, { status });
    if (saveError) {
      toast({ title: t('ui.failed_to_update_task'), description: taskErrorMessage(saveError, t), type: 'error' });
      return;
    }
    setTasks((prev) => prev.map((row) => (row.id === task.id ? updated : row)));
    setSelected(null);
    refreshWorkspaces(true);
    toast({ title: t(status === 'done' ? 'tasks.toast.completed' : 'tasks.toast.reopened'), type: 'success' });
  };

  if (section && section !== 'events') return <Navigate to={base} replace />;

  return (
    <div>
      {!scoped && <PageHeader title={t('nav.schedule')} description={t('schedule.subtitle.global')} />}
      {error && (
        <div className="mb-5">
          <Alert
            tone="error"
            title={t('tasks.loadFailed')}
            action={<Button size="sm" variant="secondary" icon={RefreshCw} onClick={() => fetchTasks()}>{t('common.retry')}</Button>}
          >
            {error}
          </Alert>
        </div>
      )}
      {loading ? <Skeleton variant="list" rows={5} /> : (
        <SmartPlanner
          tasks={visibleTasks}
          onTasksChange={setTasks}
          scoped={scoped}
          workspaceId={scoped ? workspaceId : null}
          workspaceName={scoped ? workspace?.name || '' : ''}
          readOnly={isReadOnly}
          onSelectTask={(task, actions) => { setSelected(task); setTaskActions(actions); }}
          section={section === 'events' ? 'events' : 'plan'}
          onSectionChange={(next) => navigate(next === 'events' ? `${base}/events` : base)}
        />
      )}
      <TaskDetailsModal
        task={selected}
        onClose={() => setSelected(null)}
        onTaskUpdated={(u) => { setTasks((prev) => prev.map((x) => (x.id === u.id ? u : x))); setSelected(u); refreshWorkspaces(true); }}
        onMarkDone={canChangeProgress(selected) ? () => handleToggleDone(selected) : undefined}
        onEdit={runTaskAction(taskActions?.edit)}
        onDelete={runTaskAction(taskActions?.remove)}
      />
    </div>
  );
}
