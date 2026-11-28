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

/**
 * 1. Storage Distribution by Space (Stacked Bar Chart: Files + Code Vault).
 */
export function StorageDistributionChart({ data = [], height = 280 }) {
  const t = useChartTheme();
  const filtered = data.filter((d) => (d.totalBytes || 0) > 0);

  if (!filtered.length) {
    return (
      <ChartCard
        title="Storage distribution by Space"
        subtitle="Uploaded files & Code Vault archives"
        icon={HardDrive}
        height={height}
      >
        <div className="flex h-full flex-col items-center justify-center text-center p-6 text-ink-400">
          <HardDrive className="size-8 stroke-1 text-ink-300 dark:text-ink-600 mb-2" />
          <p className="text-xs font-medium">No storage consumed yet</p>
          <p className="text-[11px] text-ink-400">Upload files or code versions to see space usage.</p>
        </div>
      </ChartCard>
    );
  }

  return (
    <ChartCard
      title="Storage distribution by Space"
      subtitle="Actual files and Code Vault archives"
      icon={HardDrive}
      height={height}
      footer={
        <ChartLegend
          items={[
            { label: 'Space Files', color: '#8b5cf6' },
            { label: 'Code Vault Releases', color: '#3b8beb' },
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
            name="Files"
            stackId="storage"
            fill="#8b5cf6"
            radius={[0, 0, 4, 4]}
            maxBarSize={40}
          />
          <Bar
            dataKey="vaultBytes"
            name="Code Vault"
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
  const filtered = data.filter((d) => (d.tasksTotal || 0) > 0);

  if (!filtered.length) {
    return (
      <ChartCard
        title="Task completion by Space"
        subtitle="Completed vs pending tasks"
        icon={CheckCircle2}
        height={height}
      >
        <div className="flex h-full flex-col items-center justify-center text-center p-6 text-ink-400">
          <CheckCircle2 className="size-8 stroke-1 text-ink-300 dark:text-ink-600 mb-2" />
          <p className="text-xs font-medium">No tasks recorded in spaces</p>
          <p className="text-[11px] text-ink-400">Add tasks to see progress by workspace.</p>
        </div>
      </ChartCard>
    );
  }

  return (
    <ChartCard
      title="Task completion by Space"
      subtitle="Completed vs pending across workspaces"
      icon={CheckCircle2}
      height={height}
      footer={
        <ChartLegend
          items={[
            { label: 'Completed', color: '#22ad80' },
            { label: 'Pending', color: '#8b5cf6' },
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
            name="Completed"
            fill="#22ad80"
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
          />
          <Bar
            dataKey="tasksPending"
            name="Pending"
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

  if (!data.length || totalTasks === 0) {
    return (
      <ChartCard
        title="Task priority distribution"
        subtitle="Priority weighting (P1–P5)"
        icon={PieIcon}
        height={height}
      >
        <div className="flex h-full flex-col items-center justify-center text-center p-6 text-ink-400">
          <PieIcon className="size-8 stroke-1 text-ink-300 dark:text-ink-600 mb-2" />
          <p className="text-xs font-medium">No tasks found</p>
          <p className="text-[11px] text-ink-400">Tasks with assigned priority will appear here.</p>
        </div>
      </ChartCard>
    );
  }

  return (
    <ChartCard
      title="Task priority distribution"
      subtitle={`${totalTasks} total tasks mapped`}
      icon={PieIcon}
      height={height}
      footer={
        <ChartLegend
          items={data.map((r) => ({
            label: r.name,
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

  if (!data.length || totalFiles === 0) {
    return (
      <ChartCard
        title="File types distribution"
        subtitle="Uploaded documents & archives"
        icon={FolderOpen}
        height={height}
      >
        <div className="flex h-full flex-col items-center justify-center text-center p-6 text-ink-400">
          <FolderOpen className="size-8 stroke-1 text-ink-300 dark:text-ink-600 mb-2" />
          <p className="text-xs font-medium">No files uploaded</p>
          <p className="text-[11px] text-ink-400">Upload PDFs, images, or documents to see breakdown.</p>
        </div>
      </ChartCard>
    );
  }

  return (
    <ChartCard
      title="File types distribution"
      subtitle={`${totalFiles} files categorized`}
      icon={FolderOpen}
      height={height}
      footer={
        <ChartLegend
          items={data.map((r) => ({
            label: `${r.name} (${formatBytes(r.bytes)})`,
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
  const hasActivity = data.some((d) => d.created > 0 || d.completed > 0 || d.filesUploaded > 0);

  return (
    <ChartCard
      title="Recent Activity"
      subtitle={`Daily actions over the last ${days} days`}
      icon={Activity}
      height={height}
      footer={
        <ChartLegend
          items={[
            { label: 'Tasks created', color: '#8b5cf6' },
            { label: 'Tasks completed', color: '#22ad80' },
            { label: 'Files uploaded', color: '#3b8beb' },
          ]}
        />
      }
    >
      {!hasActivity ? (
        <div className="flex h-full flex-col items-center justify-center text-center p-6 text-ink-400">
          <Activity className="size-8 stroke-1 text-ink-300 dark:text-ink-600 mb-2" />
          <p className="text-xs font-medium">No recorded activity in this timeframe</p>
          <p className="text-[11px] text-ink-400">Activity will automatically track as you work.</p>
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
              name="Created Tasks"
              stroke="#8b5cf6"
              strokeWidth={2}
              fill="url(#gActCreated)"
            />
            <Area
              type="monotone"
              dataKey="completed"
              name="Completed Tasks"
              stroke="#22ad80"
              strokeWidth={2}
              fill="url(#gActCompleted)"
            />
            <Area
              type="monotone"
              dataKey="filesUploaded"
              name="Files Uploaded"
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
