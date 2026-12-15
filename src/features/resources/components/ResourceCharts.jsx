import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  Activity,
  ChartPie as PieIcon,
  HardDrive,
  Timer,
  CheckCircle2,
  FolderOpen,
  AlertCircle,
  Clock,
  Sparkles,
} from 'lucide-react';
import ChartCard, { ChartLegend } from '../../../components/charts/ChartCard';
import { useChartTheme } from '../../../components/charts/chartTheme';
import { formatBytes, formatMinutes, formatShortDate } from '../../../utils/format';
import { getAccent } from '../../../lib/constants';
import { useT } from '../../../contexts/LanguageContext';

const PRIORITY_KEYS = { 1: 'charts.priority.p1', 2: 'charts.priority.p2', 3: 'charts.priority.p3', 4: 'charts.priority.p4', 5: 'charts.priority.p5' };
const FILE_TYPE_KEYS = {
  'PDF Documents': 'charts.ftype.pdf',
  Images: 'charts.ftype.images',
  'Word & Text': 'charts.ftype.word',
  Spreadsheets: 'charts.ftype.sheets',
  'Archives & Code': 'charts.ftype.archives',
  'Other Files': 'charts.ftype.other',
};

/**
 * 1. Storage Distribution by Space (Stacked Bar Chart: Files + Code Vault).
 */
export function StorageDistributionChart({ data = [], height = 280 }) {
  const t = useChartTheme();
  const { t: tr } = useT();
  const filtered = data.filter((d) => (d.totalBytes || 0) > 0);

  if (!filtered.length) {
    return (
      <ChartCard
        title={tr('charts.storage.title')}
        subtitle={tr('charts.storage.emptySub')}
        icon={HardDrive}
        height={height}
      >
        <div className="flex h-full flex-col items-center justify-center text-center p-6 text-ink-400">
          <HardDrive className="size-8 stroke-1 text-ink-300 dark:text-ink-600 mb-2" />
          <p className="text-xs font-medium">{tr('charts.storage.empty')}</p>
          <p className="text-[11px] text-ink-400">{tr('charts.storage.emptyHint')}</p>
        </div>
      </ChartCard>
    );
  }

  return (
    <ChartCard
      title={tr('charts.storage.title')}
      subtitle={tr('charts.storage.sub')}
      icon={HardDrive}
      height={height}
      footer={
        <ChartLegend
          items={[
            { label: tr('charts.storage.files'), color: '#8b5cf6' },
            { label: tr('charts.storage.vault'), color: '#3b8beb' },
          ]}
        />
      }
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={filtered} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
          <CartesianGrid stroke={t.grid} vertical={false} />
          <XAxis
            dataKey="name"
            tick={{ fill: t.axis, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tickFormatter={formatBytes}
            tick={{ fill: t.axis, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={58}
          />
          <Tooltip {...t.tooltip} formatter={(v) => formatBytes(v)} />
          <Bar
            dataKey="filesBytes"
            name={tr('charts.storage.filesShort')}
            stackId="storage"
            fill="#8b5cf6"
            radius={[0, 0, 4, 4]}
            maxBarSize={40}
          />
          <Bar
            dataKey="vaultBytes"
            name={tr('charts.storage.vaultShort')}
            stackId="storage"
            fill="#3b8beb"
            radius={[4, 4, 0, 0]}
            maxBarSize={40}
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

/**
 * 2. Task Completion by Space (Bar Chart: Completed vs Pending).
 */
export function TaskCompletionBySpaceChart({ data = [], height = 280 }) {
  const t = useChartTheme();
  const { t: tr } = useT();
  const filtered = data.filter((d) => (d.tasksTotal || 0) > 0);

  if (!filtered.length) {
    return (
      <ChartCard
        title={tr('charts.tasks.title')}
        subtitle={tr('charts.tasks.emptySub')}
        icon={CheckCircle2}
        height={height}
      >
        <div className="flex h-full flex-col items-center justify-center text-center p-6 text-ink-400">
          <CheckCircle2 className="size-8 stroke-1 text-ink-300 dark:text-ink-600 mb-2" />
          <p className="text-xs font-medium">{tr('charts.tasks.empty')}</p>
          <p className="text-[11px] text-ink-400">{tr('charts.tasks.emptyHint')}</p>
        </div>
      </ChartCard>
    );
  }

  return (
    <ChartCard
      title={tr('charts.tasks.title')}
      subtitle={tr('charts.tasks.sub')}
      icon={CheckCircle2}
      height={height}
      footer={
        <ChartLegend
          items={[
            { label: tr('charts.tasks.completed'), color: '#22ad80' },
            { label: tr('charts.tasks.pending'), color: '#8b5cf6' },
          ]}
        />
      }
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={filtered} margin={{ top: 8, right: 8, left: -10, bottom: 0 }} barGap={4}>
          <CartesianGrid stroke={t.grid} vertical={false} />
          <XAxis
            dataKey="name"
            tick={{ fill: t.axis, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: t.axis, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            allowDecimals={false}
          />
          <Tooltip {...t.tooltip} />
          <Bar
            dataKey="tasksCompleted"
            name={tr('charts.tasks.completed')}
            fill="#22ad80"
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
          />
          <Bar
            dataKey="tasksPending"
            name={tr('charts.tasks.pending')}
            fill="#8b5cf6"
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
          />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

/**
 * 3. Task Priority Distribution (Donut Chart: P1 Critical to P5 Minimal).
 */
export function TaskPriorityChart({ data = [], totalTasks = 0, height = 260 }) {
  const t = useChartTheme();
  const { t: tr } = useT();

  if (!data.length || totalTasks === 0) {
    return (
      <ChartCard
        title={tr('charts.priority.title')}
        subtitle={tr('charts.priority.emptySub')}
        icon={PieIcon}
        height={height}
      >
        <div className="flex h-full flex-col items-center justify-center text-center p-6 text-ink-400">
          <PieIcon className="size-8 stroke-1 text-ink-300 dark:text-ink-600 mb-2" />
          <p className="text-xs font-medium">{tr('charts.priority.empty')}</p>
          <p className="text-[11px] text-ink-400">{tr('charts.priority.emptyHint')}</p>
        </div>
      </ChartCard>
    );
  }

  return (
    <ChartCard
      title={tr('charts.priority.title')}
      subtitle={tr('charts.priority.sub', { n: totalTasks })}
      icon={PieIcon}
      height={height}
      footer={
        <ChartLegend
          items={data.map((r) => ({
            label: PRIORITY_KEYS[r.priority] ? tr(PRIORITY_KEYS[r.priority]) : r.name,
            color: r.color,
            value: r.count,
          }))}
        />
      }
    >
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="count"
            nameKey="name"
            innerRadius="56%"
            outerRadius="84%"
            paddingAngle={3}
            cornerRadius={6}
            stroke="none"
          >
            {data.map((r) => (
              <Cell key={r.priority} fill={r.color} />
            ))}
          </Pie>
          <Tooltip {...t.tooltip} />
        </PieChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

/**
 * 4. File Types Distribution (Donut Chart: PDFs, Images, Word, Spreadsheets, Archives).
 */
export function FileTypesChart({ data = [], totalFiles = 0, height = 260 }) {
  const t = useChartTheme();
  const { t: tr } = useT();

  if (!data.length || totalFiles === 0) {
    return (
      <ChartCard
        title={tr('charts.types.title')}
        subtitle={tr('charts.types.emptySub')}
        icon={FolderOpen}
        height={height}
      >
        <div className="flex h-full flex-col items-center justify-center text-center p-6 text-ink-400">
          <FolderOpen className="size-8 stroke-1 text-ink-300 dark:text-ink-600 mb-2" />
          <p className="text-xs font-medium">{tr('charts.types.empty')}</p>
          <p className="text-[11px] text-ink-400">{tr('charts.types.emptyHint')}</p>
        </div>
      </ChartCard>
    );
  }

  return (
    <ChartCard
      title={tr('charts.types.title')}
      subtitle={tr('charts.types.sub', { n: totalFiles })}
      icon={FolderOpen}
      height={height}
      footer={
        <ChartLegend
          items={data.map((r) => ({
            label: `${FILE_TYPE_KEYS[r.name] ? tr(FILE_TYPE_KEYS[r.name]) : r.name} (${formatBytes(r.bytes)})`,
            color: r.color,
            value: r.count,
          }))}
        />
      }
    >
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="count"
            nameKey="name"
            innerRadius="56%"
            outerRadius="84%"
            paddingAngle={3}
            cornerRadius={6}
            stroke="none"
          >
            {data.map((r) => (
              <Cell key={r.name} fill={r.color} />
            ))}
          </Pie>
          <Tooltip
            {...t.tooltip}
            formatter={(val, name, item) => [`${val} files (${formatBytes(item.payload.bytes)})`, name]}
          />
        </PieChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

/**
 * 5. Real Activity Timeline (Area Chart: tasks created/completed and files uploaded).
 */
export function ActivityTimelineChart({ data = [], days = 14, height = 260 }) {
  const t = useChartTheme();
  const { t: tr } = useT();
  const hasActivity = data.some((d) => d.created > 0 || d.completed > 0 || d.filesUploaded > 0);

  return (
    <ChartCard
      title={tr('charts.activity.title')}
      subtitle={tr('charts.activity.sub', { n: days })}
      icon={Activity}
      height={height}
      footer={
        <ChartLegend
          items={[
            { label: tr('charts.activity.created'), color: '#8b5cf6' },
            { label: tr('charts.activity.completed'), color: '#22ad80' },
            { label: tr('charts.activity.files'), color: '#3b8beb' },
          ]}
        />
      }
    >
      {!hasActivity ? (
        <div className="flex h-full flex-col items-center justify-center text-center p-6 text-ink-400">
          <Activity className="size-8 stroke-1 text-ink-300 dark:text-ink-600 mb-2" />
          <p className="text-xs font-medium">{tr('charts.activity.empty')}</p>
          <p className="text-[11px] text-ink-400">{tr('charts.activity.emptyHint')}</p>
        </div>
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
            <defs>
              <linearGradient id="gActCreated" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.35} />
                <stop offset="100%" stopColor="#8b5cf6" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="gActCompleted" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#22ad80" stopOpacity={0.3} />
                <stop offset="100%" stopColor="#22ad80" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="gActFiles" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#3b8beb" stopOpacity={0.25} />
                <stop offset="100%" stopColor="#3b8beb" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={t.grid} vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: t.axis, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              interval="preserveStartEnd"
              minTickGap={24}
            />
            <YAxis
              tick={{ fill: t.axis, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              allowDecimals={false}
            />
            <Tooltip {...t.tooltip} cursor={{ stroke: '#8b5cf6', strokeOpacity: 0.3 }} />
            <Area
              type="monotone"
              dataKey="created"
              name={tr('charts.activity.createdShort')}
              stroke="#8b5cf6"
              strokeWidth={2}
              fill="url(#gActCreated)"
            />
            <Area
              type="monotone"
              dataKey="completed"
              name={tr('charts.activity.completedShort')}
              stroke="#22ad80"
              strokeWidth={2}
              fill="url(#gActCompleted)"
            />
            <Area
              type="monotone"
              dataKey="filesUploaded"
              name={tr('charts.activity.filesShort')}
              stroke="#3b8beb"
              strokeWidth={2}
              fill="url(#gActFiles)"
            />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </ChartCard>
  );
}

// Legacy exports kept for backwards compatibility
export { StorageChart, TimeLoadChart, TaskStatusChart, ActivityChart, spaceRows } from './ResourceChartsLegacy';
