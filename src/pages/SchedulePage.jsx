import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import Alert from '../components/ui/Alert';
import Button from '../components/ui/Button';
import PageHeader from '../components/ui/PageHeader';
import Skeleton from '../components/ui/Skeleton';
import SmartPlanner from '../features/scheduler/components/SmartPlanner';
import { useLiveTasks } from '../features/tasks/useLiveTasks';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { useAuth } from '../contexts/AuthContext';
import { useT } from '../contexts/LanguageContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { personalTaskView } from '../lib/taskAssignees';
import { ensureHiddenLoaded, withoutTrashed } from '../services/hiddenItems.service';
import { getAllTasksForUser, getTasksForWorkspace } from '../services/tasks.service';

/**
 * The schedule: "My plan" and "Events", each with its own address.
 * Global at /app/schedule(/events), or one Space's at /app/w/:workspaceId/scheduler(/events).
 */
export default function SchedulePage() {
  const { workspaceId, workspace, scoped } = useSpaceScope();
  const { section } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { getSpace, planningExcludedIds, tasks: allTasks } = useWorkspaces();
  const { t } = useT();
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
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
      if (!scoped || d.workspaceId === workspaceId || (d.kind === 'space' && d.id === workspaceId)) fetchTasks(isCurrent);
    };
    const onFocus = (event) => {
      const { taskId, task, focus_seconds: seconds } = event.detail || {};
      const patch = task || (seconds !== undefined ? { focus_seconds: seconds } : null);
      if (!taskId || !patch) return;
      setTasks((prev) => prev.map((row) => (row.id === taskId ? { ...row, ...patch } : row)));
    };
    window.addEventListener('ms:shared-visibility-changed', onVisibility);
    window.addEventListener('ms:task-focus-updated', onFocus);
    return () => {
      active = false;
      window.removeEventListener('ms:shared-visibility-changed', onVisibility);
      window.removeEventListener('ms:task-focus-updated', onFocus);
    };
  }, [fetchTasks, scoped, workspaceId]);

  useLiveTasks({ workspaceId: scoped ? workspaceId : null, setTasks });

  // The account has one plan, whichever page is open: the tasks of the Spaces this person can
  // work in, leaving out isolated and suspended ones. A Space page only shows its own part.
  // Teammates' tasks are in it too, never planned: work that waits for them has to know.
  const inAccount = useCallback((id) => {
    const space = id ? getSpace(id) : null;
    return Boolean(space) && !space.is_readonly && !planningExcludedIds.has(String(id)) && ['owner', 'editor'].includes(space.my_role);
  }, [getSpace, planningExcludedIds]);
  const accountTasks = useMemo(() => {
    if (scoped && !inAccount(workspaceId)) return null; // isolated or read-only: it plans itself
    const rows = scoped ? [...allTasks.filter((task) => String(task.workspace_id) !== String(workspaceId)), ...tasks.filter((task) => String(task.workspace_id) === String(workspaceId))] : tasks;
    return rows.filter((task) => inAccount(task?.workspace_id));
  }, [scoped, workspaceId, allTasks, tasks, inAccount]);
  // A Space shows everyone's tasks; the global schedule, this person's own.
  const visibleTasks = useMemo(
    () => (scoped ? tasks : accountTasks.flatMap((task) => personalTaskView(task, user?.id) || [])),
    [scoped, tasks, accountTasks, user?.id],
  );

  const isReadOnly = scoped && (!workspace || workspace.my_role === 'viewer' || workspace.is_readonly);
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
          accountTasks={accountTasks}
          onTasksChange={setTasks}
          scoped={scoped}
          workspaceId={scoped ? workspaceId : null}
          workspaceName={scoped ? workspace?.name || '' : ''}
          readOnly={isReadOnly}
          section={section === 'events' ? 'events' : 'plan'}
          onSectionChange={(next) => navigate(next === 'events' ? `${base}/events` : base)}
        />
      )}
    </div>
  );
}
