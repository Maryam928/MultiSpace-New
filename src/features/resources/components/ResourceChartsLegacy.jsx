import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts';
import { Activity, ChartPie as PieIcon, HardDrive, Timer } from 'lucide-react';
import ChartCard, { ChartLegend } from '../../../components/charts/ChartCard';
import { useChartTheme } from '../../../components/charts/chartTheme';
import { formatBytes, formatMinutes, formatShortDate } from '../../../utils/format';
import { getAccent } from '../../../lib/constants';
import { useT } from '../../../contexts/LanguageContext';

export function ActivityChart({ data = [], height = 260 }) {
  const t = useChartTheme();
  const { t: tr } = useT();
  const rows = data.map((d) => ({ ...d, label: d.label || formatShortDate(d.date) }));
  return (
    <ChartCard
      title={tr('charts.legacy.activity')}
      subtitle={tr('charts.legacy.timeline')}
      icon={Activity}
      height={height}
      footer={<ChartLegend items={[{ label: tr('charts.activity.created'), color: '#8b5cf6' }, { label: tr('charts.activity.completed'), color: '#22ad80' }]} />}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid stroke={t.grid} vertical={false} />
          <XAxis dataKey="label" tick={{ fill: t.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fill: t.axis, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
          <Tooltip {...t.tooltip} />
          <Area type="monotone" dataKey="created" name={tr('charts.legacy.created')} stroke="#8b5cf6" strokeWidth={2.5} fill="#8b5cf6" fillOpacity={0.2} />
          <Area type="monotone" dataKey="completed" name={tr('charts.legacy.completed')} stroke="#22ad80" strokeWidth={2.5} fill="#22ad80" fillOpacity={0.2} />
        </AreaChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

const STATUS_COLORS = { todo: '#a27cec', in_progress: '#3b8beb', done: '#22ad80', cancelled: '#f26d3d' };
const STATUS_LABELS = { todo: 'To do', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' };

export function TaskStatusChart({ usage = {}, height = 220, plainIcon = false }) {
  const t = useChartTheme();
  const { t: tr } = useT();
  const total = usage.tasks_total || 0;
  const doneCount = usage.done || 0;
  const donePct = total > 0 ? Math.round((doneCount / total) * 100) : 0;

  const rows = ['todo', 'in_progress', 'done', 'cancelled']
    .map((key) => {
      const value = usage[key] || 0;
      const pct = total > 0 ? Math.round((value / total) * 100) : 0;
      return { key, name: tr(`tasks.status.${key}`), value, pct };
    })
    .filter((r) => r.value > 0);

  return (
    <ChartCard
      title={tr('charts.legacy.statusTitle')}
      subtitle={tr('charts.legacy.statusSub', { n: total, pct: donePct })}
      icon={PieIcon}
      height={height}
      plainIcon={plainIcon}
      footer={
        <ChartLegend
          items={rows.map((r) => ({
            label: r.name,
            color: STATUS_COLORS[r.key],
            value: `${r.value} (${r.pct}%)`,
          }))}
        />
      }
    >
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={rows} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="88%" paddingAngle={3} cornerRadius={6} stroke="none">
            {rows.map((r) => (
              <Cell key={r.key} fill={STATUS_COLORS[r.key]} />
            ))}
          </Pie>
          <Tooltip
            {...t.tooltip}
            formatter={(val, name) => {
              const pct = total > 0 ? Math.round((Number(val) / total) * 100) : 0;
              return [`${val} (${pct}%)`, name];
            }}
          />
        </PieChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function StorageChart({ rows = [], height = 260 }) {
  const t = useChartTheme();
  const { t: tr } = useT();
  return (
    <ChartCard
      title={tr('charts.legacy.storageTitle')}
      subtitle={tr('charts.legacy.storageSub')}
      icon={HardDrive}
      height={height}
      footer={<ChartLegend items={[{ label: tr('charts.legacy.files'), color: '#8b5cf6' }, { label: 'Code Vault', color: '#3b8beb' }]} />}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
          <CartesianGrid stroke={t.grid} vertical={false} />
          <XAxis dataKey="name" tick={{ fill: t.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={formatBytes} tick={{ fill: t.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={56} />
          <Tooltip {...t.tooltip} formatter={(v) => formatBytes(v)} />
          <Bar dataKey="files_bytes" name={tr('charts.legacy.files')} stackId="s" fill="#8b5cf6" radius={[0, 0, 6, 6]} maxBarSize={44} />
          <Bar dataKey="vault_bytes" name="Code Vault" stackId="s" fill="#3b8beb" radius={[6, 6, 0, 0]} maxBarSize={44} />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function TimeLoadChart({ rows = [], height = 260 }) {
  const t = useChartTheme();
  const { t: tr } = useT();
  return (
    <ChartCard
      title={tr('charts.legacy.timeTitle')}
      subtitle={tr('charts.legacy.timeSub')}
      icon={Timer}
      height={height}
      footer={<ChartLegend items={[{ label: tr('charts.legacy.planned'), color: '#d4bfff' }, { label: tr('charts.legacy.completed'), color: '#22ad80' }]} />}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barGap={4}>
          <CartesianGrid stroke={t.grid} vertical={false} />
          <XAxis dataKey="name" tick={{ fill: t.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis tickFormatter={formatMinutes} tick={{ fill: t.axis, fontSize: 11 }} axisLine={false} tickLine={false} width={48} />
          <Tooltip {...t.tooltip} formatter={(v) => formatMinutes(v)} />
          <Bar dataKey="planned_minutes" name={tr('charts.legacy.planned')} fill="#d4bfff" radius={[6, 6, 0, 0]} maxBarSize={28} />
          <Bar dataKey="completed_minutes" name={tr('charts.legacy.completed')} fill="#22ad80" radius={[6, 6, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function spaceRows(spaces, usageFor) {
  return spaces.map((w) => ({ name: w.name, color: getAccent(w.color).hex, ...usageFor(w.id) }));
}
