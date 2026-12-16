import { useState, useEffect, useMemo, useCallback } from 'react';
import { HardDrive, Timer, Gauge, Activity as ActivityIcon, CheckCircle2, Clock, Layers, FolderOpen, PieChart as PieIcon, Info, Calendar, Filter, RefreshCw, Sparkles, ShieldCheck } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Card, { CardHeader } from '../components/ui/Card';
import StatCard from '../components/ui/StatCard';
import ProgressBar from '../components/ui/ProgressBar';
import Badge from '../components/ui/Badge';
import Button from '../components/ui/Button';
import Spinner from '../components/ui/Spinner';
import EmptyState from '../components/ui/EmptyState';
import WorkspaceIcon from '../features/workspaces/components/WorkspaceIcon';
import {
  StorageDistributionChart,
  TaskCompletionBySpaceChart,
  TaskPriorityChart,
  FileTypesChart,
  ActivityTimelineChart,
} from '../features/resources/components/ResourceCharts';
import { useSpaceScope } from '../features/workspaces/useSpaceScope';
import { useWorkspaces } from '../contexts/WorkspaceContext';
import { useAuth } from '../contexts/AuthContext';
import { useT } from '../contexts/LanguageContext';
import { workspaceChoiceLabel } from '../lib/workspaceLabels';
import { calculateRealResourceMetrics } from '../services/resources.service';
import { myActiveTasks } from '../lib/taskAssignees';
import { STORAGE_QUOTA_BYTES } from '../lib/constants';
import { formatBytes, formatMinutes } from '../utils/format';

const DATE_RANGE_OPTIONS = [
  { value: '7', key: 'resources.range.7' },
  { value: '14', key: 'resources.range.14' },
  { value: '30', key: 'resources.range.30' },
];

const SPACE_KINDS = ['study', 'coding', 'work', 'personal', 'custom'];
const spaceKindLabel = (type, t) => (SPACE_KINDS.includes(type) ? t(`spaces.kind.${type}`) : type);

/**
 * Resource Dashboard: Real-time overview of application resource usage across workspaces.
 * Measures real database records: tasks, files, code releases, and activity timelines.
 */
export default function ResourcesPage() {
  const { workspace, scoped } = useSpaceScope();
  const { workspaces, tasks: allTasks, files, isolatedIds, loading: spacesLoading } = useWorkspaces();
  const { user } = useAuth();
  const { t } = useT();

  const [selectedSpaceId, setSelectedSpaceId] = useState(scoped && workspace?.id ? workspace.id : 'all');
  const [dateRange, setDateRange] = useState('14');
  const [metrics, setMetrics] = useState(null);
  // "All spaces" counts use the same "my tasks" rule as the Dashboard, Tasks and Spaces pages;
  // a single selected Space shows that Space's tasks.
  const tasks = useMemo(
    () => (selectedSpaceId === 'all' ? myActiveTasks(allTasks, workspaces, user?.id, isolatedIds || new Set()) : allTasks),
    [selectedSpaceId, allTasks, workspaces, user?.id, isolatedIds],
  );
  const [loading, setLoading] = useState(true);

  // Sync selected space if space scope changes
  useEffect(() => {
    if (scoped && workspace?.id) {
      setSelectedSpaceId(workspace.id);
    }
  }, [scoped, workspace?.id]);

  const loadMetrics = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);

    try {
      const data = await calculateRealResourceMetrics({
        userId: user.id,
        workspaces,
        tasks,
        files,
        selectedSpaceId,
        dateRangeDays: Number(dateRange) || 14,
      });
      setMetrics(data);
    } catch (err) {
      console.error('Failed to calculate resource metrics:', err);
    } finally {
      setLoading(false);
    }
  }, [user?.id, workspaces, tasks, files, selectedSpaceId, dateRange]);

  useEffect(() => {
    loadMetrics();
  }, [loadMetrics]);

  const activeSpace = useMemo(() => {
    if (selectedSpaceId === 'all') return null;
    return workspaces.find((w) => w.id === selectedSpaceId) || null;
  }, [workspaces, selectedSpaceId]);

  if (spacesLoading && !workspaces.length) {
    return (
      <div className="flex min-h-64 items-center justify-center rounded-2xl border border-ink-100 bg-white/50 p-8 dark:border-ink-800 dark:bg-ink-900/50">
        <Spinner className="size-8 text-brand-500" />
        <span className="ms-3 text-sm text-ink-500">{t('resources.loading')}</span>
      </div>
    );
  }

  if (!workspaces.length) {
    return (
      <EmptyState
        icon={Layers}
        title={t('resources.noSpaces')}
        description={t('resources.noSpacesHint')}
      />
    );
  }

  const completionPct =
    metrics?.tasksTotal > 0
      ? Math.round((metrics.tasksCompleted / metrics.tasksTotal) * 100)
      : 0;

  const storageUsed = metrics?.totalStorageBytes || 0;
  const storageQuotaPct = Math.min(100, (storageUsed / STORAGE_QUOTA_BYTES) * 100);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      {scoped ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-ink-900 dark:text-white">
              {t('resources.scopedTitle', { space: workspace?.name || '' })}
            </h2>
            <p className="text-xs text-ink-500 dark:text-ink-400">
              {t('resources.scopedHint')}
            </p>
          </div>
          <Button size="sm" variant="secondary" icon={RefreshCw} onClick={loadMetrics}>
            {t('common.refresh')}
          </Button>
        </div>
      ) : (
        <PageHeader
          eyebrow={t('resources.eyebrow')}
          title={t('resources.title')}
          description={t('resources.description')}
          actions={
            <Button size="sm" variant="secondary" icon={RefreshCw} onClick={loadMetrics}>
              {t('common.refresh')}
            </Button>
          }
        />
      )}

      {/* Filter Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ink-200/80 bg-white p-3.5 shadow-2xs dark:border-ink-800 dark:bg-ink-900">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-ink-400">
            <Filter className="size-3.5" /> {t('resources.filterSpace')}
          </span>
          <select
            value={selectedSpaceId}
            onChange={(e) => setSelectedSpaceId(e.target.value)}
            className="h-8 rounded-xl border border-ink-200 bg-ink-50 px-3 text-xs font-semibold text-ink-800 focus:border-brand-400 focus:outline-none dark:border-ink-700 dark:bg-ink-800 dark:text-ink-100"
          >
            <option value="all">{t('resources.allSpaces', { n: workspaces.length })}</option>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {workspaceChoiceLabel(w, t('invites.shared'))} ({spaceKindLabel(w.type, t)})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-ink-400">
            <Calendar className="size-3.5" /> {t('resources.period')}
          </span>
          <select
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value)}
            className="h-8 rounded-xl border border-ink-200 bg-ink-50 px-3 text-xs font-semibold text-ink-800 focus:border-brand-400 focus:outline-none dark:border-ink-700 dark:bg-ink-800 dark:text-ink-100"
          >
            {DATE_RANGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {t(opt.key)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Real Statistics Key Metrics Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Metric 1 & 7: Storage Used */}
        <StatCard
          icon={HardDrive}
          label={t('resources.storageUsed')}
          value={formatBytes(storageUsed)}
          hint={t('resources.storageHint', { left: formatBytes(STORAGE_QUOTA_BYTES - storageUsed), pct: storageQuotaPct.toFixed(1) })}
          tone="brand"
        />

        {/* Metric 2 & 4: Total & Pending Tasks */}
        <StatCard
          icon={Clock}
          label={t('resources.pending')}
          value={metrics?.tasksPending ?? 0}
          hint={t('resources.pendingHint', { n: metrics?.tasksTotal ?? 0 })}
          tone="sky"
        />

        {/* Metric 3: Completed Tasks */}
        <StatCard
          icon={CheckCircle2}
          label={t('resources.completed')}
          value={metrics?.tasksCompleted ?? 0}
          hint={t('resources.completedHint', { pct: completionPct })}
          tone="mint"
        />

        {/* Metric 5 & 6: Files & Archives */}
        <StatCard
          icon={FolderOpen}
          label={t('resources.files')}
          value={metrics?.filesCount ?? 0}
          hint={t('resources.filesHint', { size: formatBytes(metrics?.filesBytes ?? 0) })}
          tone="peach"
        />
      </div>

      {/* Visual Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Chart 1: Storage by Space */}
        <StorageDistributionChart
          data={metrics?.spaceAnalytics || []}
          height={280}
        />

        {/* Chart 2: Task Completion by Space */}
        <TaskCompletionBySpaceChart
          data={metrics?.spaceAnalytics || []}
          height={280}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Chart 3: Task Priority Distribution */}
        <TaskPriorityChart
          data={metrics?.priorityData || []}
          totalTasks={metrics?.tasksTotal || 0}
          height={260}
        />

        {/* Chart 4: File Types Distribution */}
        <FileTypesChart
          data={metrics?.fileTypesData || []}
          totalFiles={metrics?.filesCount || 0}
          height={260}
        />

        {/* Metric 8: Real Activity Timeline */}
        <div className="lg:col-span-1">
          <ActivityTimelineChart
            data={metrics?.activitySeries || []}
            days={dateRange}
            height={260}
          />
        </div>
      </div>

      {/* Per-Space Detailed Breakdown List */}
      <Card>
        <CardHeader
          title={selectedSpaceId === 'all' ? t('resources.usageAll') : t('resources.usageOne', { space: activeSpace?.name || '' })}
          subtitle={t('resources.usageHint')}
          icon={Layers}
        />
        <div className="space-y-5">
          {(metrics?.spaceAnalytics || []).map((s) => {
            const spaceBytes = s.totalBytes || 0;
            const spaceQuotaPct = (spaceBytes / STORAGE_QUOTA_BYTES) * 100;
            const taskPct = s.tasksTotal > 0 ? (s.tasksCompleted / s.tasksTotal) * 100 : 0;

            return (
              <div
                key={s.id}
                className="grid gap-3 sm:grid-cols-[14rem_1fr_1fr] sm:items-center rounded-2xl border border-ink-100 bg-ink-50/50 p-4 dark:border-ink-800 dark:bg-ink-850/40"
              >
                <div className="flex items-center gap-3">
                  <WorkspaceIcon workspace={s} size="sm" />
                  <div>
                    <span className="font-semibold text-sm text-ink-900 dark:text-white">
                      {s.name}
                    </span>
                    <p className="text-xs text-ink-400">{t('resources.spaceType', { type: spaceKindLabel(s.type, t) })}</p>
                  </div>
                </div>

                {/* Storage Bar */}
                <div>
                  <div className="mb-1 flex justify-between text-xs text-ink-600 dark:text-ink-300">
                    <span className="font-medium">{t('resources.totalStorage')}</span>
                    <span>
                      {formatBytes(spaceBytes)}{' '}
                      <span className="text-ink-400 text-[11px]">
                        ({t('resources.filesCount', { n: s.filesCount })}{s.vaultBytes > 0 ? ` + ${t('resources.codeSize', { size: formatBytes(s.vaultBytes) })}` : ''})
                      </span>
                    </span>
                  </div>
                  <ProgressBar
                    value={Math.max(2, spaceQuotaPct * 5)}
                    color="brand"
                    size="sm"
                    label={t('resources.storageOf', { space: s.name })}
                  />
                </div>

                {/* Task Progress Bar */}
                <div>
                  <div className="mb-1 flex justify-between text-xs text-ink-600 dark:text-ink-300">
                    <span className="font-medium">{t('resources.taskProgress')}</span>
                    <span>
                      {t('resources.doneOf', { done: s.tasksCompleted, total: s.tasksTotal, pct: Math.round(taskPct) })}
                    </span>
                  </div>
                  <ProgressBar
                    value={taskPct}
                    color="mint"
                    size="sm"
                    label={t('resources.tasksOf', { space: s.name })}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Honesty Notice & Disclaimer */}
        <div className="mt-6 rounded-2xl border border-sky-100 bg-sky-50/60 p-4 dark:border-sky-900/40 dark:bg-sky-950/20">
          <div className="flex items-start gap-3">
            <ShieldCheck className="size-5 shrink-0 text-sky-600 dark:text-sky-400 mt-0.5" />
            <div className="space-y-1">
              <p className="text-xs font-semibold text-sky-950 dark:text-sky-200">
                {t('resources.noticeTitle')}
              </p>
              <p className="text-xs leading-relaxed text-sky-800 dark:text-sky-300">
                {t('resources.noticeBody')}
              </p>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
