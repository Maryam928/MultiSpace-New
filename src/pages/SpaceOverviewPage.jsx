import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ListTodo,
  CircleCheck,
  Timer,
  HardDrive,
  ArrowRight,
  Braces,
  Plus,
  Plug,
  FolderOpen,
} from 'lucide-react';
import Card, { CardHeader } from '../components/ui/Card';
import StatCard from '../components/ui/StatCard';
import EmptyState from '../components/ui/EmptyState';
import Spinner from '../components/ui/Spinner';
import Button from '../components/ui/Button';
import TaskList from '../features/tasks/components/TaskList';
import TaskDetailsModal from '../features/tasks/components/TaskDetailsModal';
import FileTypeIcon from '../features/files/components/FileTypeIcon';
import ShortcutCard from '../features/shortcuts/components/ShortcutCard';
import InAppMiniWindow from '../features/shortcuts/components/InAppMiniWindow';
import ProjectCard from '../features/codeVault/components/ProjectCard';
import { TaskStatusChart } from '../features/resources/components/ResourceCharts';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { useAuth } from '../contexts/AuthContext';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { getTasksForWorkspace } from '../services/tasks.service';
import { getFilesForWorkspace } from '../services/files.service';
import { getAppsForWorkspace } from '../services/connectedApps.service';
import { getProjectsForWorkspace } from '../services/codeVault.service';
import { formatBytes, formatMinutes } from '../utils/format';

function SeeAll({ to, children = 'See all' }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-1 text-sm font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-300"
    >
      {children} <ArrowRight className="size-4 rtl:rotate-180" />
    </Link>
  );
}

export default function SpaceOverviewPage() {
  const { workspace } = useSpaceScope();
  const { user } = useAuth();
  const { getUsageFor } = useWorkspaces();
  const navigate = useNavigate();

  const [selectedTask, setSelectedTask] = useState(null);
  const [selectedApp, setSelectedApp] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [files, setFiles] = useState([]);
  const [apps, setApps] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);

  const base = `/app/w/${workspace?.id}`;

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
        const [tasksRes, filesRes, appsRes, projectsRes] = await Promise.all([
          getTasksForWorkspace(workspace.id, user.id),
          getFilesForWorkspace(workspace.id, user.id),
          getAppsForWorkspace(workspace.id, user.id),
          workspace.type === 'coding'
            ? getProjectsForWorkspace(workspace.id, user.id)
            : Promise.resolve({ data: [] }),
        ]);

        if (active) {
          setTasks(tasksRes.data || []);
          // Normalize file shape if necessary
          setFiles(
            (filesRes.data || []).map((f) => ({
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
  }, [workspace?.id, workspace?.type, user?.id]);

  if (!workspace) return null;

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

  return (
    <div className="space-y-6">
      {/* Space Headline Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={ListTodo}
          label="Open tasks"
          value={usage.todo + usage.in_progress}
          tone="brand"
          hint={`${usage.overdue} overdue`}
        />
        <StatCard
          icon={CircleCheck}
          label="Completed"
          value={usage.done}
          tone="mint"
          hint={`${usage.tasks_total} tasks total`}
        />
        <StatCard
          icon={Timer}
          label="Time load"
          value={formatMinutes(usage.planned_minutes)}
          tone="sky"
          hint={`${formatMinutes(usage.completed_minutes)} completed`}
        />
        <StatCard
          icon={HardDrive}
          label="Storage"
          value={formatBytes(usage.files_bytes + usage.vault_bytes)}
          tone="peach"
          hint={`${usage.files_count} files stored`}
        />
      </div>

      {loading ? (
        <div className="flex min-h-48 items-center justify-center rounded-3xl border border-ink-100 bg-white/50 p-8 dark:border-ink-800 dark:bg-ink-900/50">
          <Spinner className="size-6 text-brand-500" />
          <span className="ms-2 text-sm text-ink-500">Loading space overview…</span>
        </div>
      ) : (
        <>
          {/* Top Tasks & Status Chart */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <section className="xl:col-span-2">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-ink-900 dark:text-white">
                  Top open tasks
                </h2>
                <SeeAll to={`${base}/tasks`} />
              </div>
              {openTasks.length ? (
                <TaskList tasks={openTasks} onSelect={setSelectedTask} />
              ) : (
                <EmptyState
                  icon={CircleCheck}
                  title="No open tasks"
                  description="All tasks in this space are completed or none have been added yet."
                  action={
                    <Button
                      size="sm"
                      icon={Plus}
                      onClick={() => navigate(`${base}/tasks`)}
                    >
                      Manage Tasks
                    </Button>
                  }
                />
              )}
            </section>
            <TaskStatusChart usage={usage} height={200} />
          </div>

          {/* Coding Space: Code Vault Projects */}
          {workspace.type === 'coding' && (
            <Card>
              <CardHeader
                title="Code Vault"
                subtitle="Repositories and projects in this coding space"
                icon={Braces}
                action={<SeeAll to={`${base}/vault`}>Open vault</SeeAll>}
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
                    No code projects in this space yet.
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Plus}
                    className="mt-3"
                    onClick={() => navigate(`${base}/vault`)}
                  >
                    Open Code Vault
                  </Button>
                </div>
              )}
            </Card>
          )}

          {/* Files & Connected Apps Grid */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Files Card */}
            <Card>
              <CardHeader
                title="Files & Documents"
                icon={FolderOpen}
                action={<SeeAll to={`${base}/files`} />}
              />
              {recentFiles.length ? (
                <ul className="space-y-1">
                  {recentFiles.map((f) => (
                    <li
                      key={f.id}
                      className="flex items-center gap-3 rounded-2xl p-2 transition hover:bg-ink-50 dark:hover:bg-ink-800"
                    >
                      <FileTypeIcon mime={f.mime_type} />
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink-900 dark:text-white">
                        {f.name}
                      </span>
                      <span className="text-xs text-ink-400">
                        {formatBytes(f.size_bytes)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="py-3 text-center">
                  <p className="text-sm text-ink-500 dark:text-ink-400">No files uploaded yet.</p>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-2"
                    onClick={() => navigate(`${base}/files`)}
                  >
                    Go to Files
                  </Button>
                </div>
              )}
            </Card>

            {/* Connected Apps Card */}
            <Card>
              <CardHeader
                title="Connected Apps"
                icon={Plug}
                action={<SeeAll to={`${base}/apps`} />}
              />
              {topApps.length ? (
                <div className="grid grid-cols-2 gap-3">
                  {topApps.map((s) => (
                    <ShortcutCard
                      key={s.id}
                      shortcut={s}
                      workspaceName={workspace?.name}
                      onOpenViewer={(app) => setSelectedApp(app)}
                    />
                  ))}
                </div>
              ) : (
                <div className="py-3 text-center">
                  <p className="text-sm text-ink-500 dark:text-ink-400">
                    No app shortcuts connected yet.
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-2"
                    onClick={() => navigate(`${base}/apps`)}
                  >
                    Connect an App
                  </Button>
                </div>
              )}
            </Card>
          </div>
        </>
      )}

      {selectedTask && (
        <TaskDetailsModal task={selectedTask} onClose={() => setSelectedTask(null)} />
      )}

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
