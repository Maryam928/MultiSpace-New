import { useEffect, useMemo, useRef } from 'react';
import { AlertTriangle, CalendarClock, Flag, MapPin, Pin, Target } from 'lucide-react';
import Avatar from '../../../components/ui/Avatar';
import { MINUTE_MS, toMs, zonedParts } from '../../../lib/planning';
import { getAccent } from '../../../lib/constants';
import { cn } from '../../../utils/cn';

const HATCH = 'repeating-linear-gradient(135deg, transparent 0 6px, rgb(139 92 246 / 0.10) 6px 7.5px)';
const PX_PER_HOUR = 264; // day view: a 30-minute task is wide enough for its title and time
const DAY_LANE_H = 96;

const minuteOfDay = (ms, tz) => {
  const p = zonedParts(ms, tz);
  return p.hour * 60 + p.minute;
};

function compactTimeRange(timeFmt, start, end) {
  const startParts = timeFmt.formatToParts(start);
  const endParts = timeFmt.formatToParts(end);
  const startPeriod = startParts.find((part) => part.type === 'dayPeriod')?.value;
  const endPeriod = endParts.find((part) => part.type === 'dayPeriod')?.value;
  if (!startPeriod || startPeriod !== endPeriod) return `${timeFmt.format(start)} – ${timeFmt.format(end)}`;
  const clock = (parts) => parts.filter((part) => part.type !== 'dayPeriod').map((part) => part.value).join('').trim();
  return `${clock(startParts)}–${clock(endParts)} ${startPeriod}`;
}

/**
 * Schedule views. Only shows the data it is given; it never edits anything.
 * - Week: one column per day, one row per lane (fixed events + each Space).
 *   Every item is a readable card (title, time, length) in time order.
 * - Day: time runs horizontally with a fixed width per hour; one lane per Space.
 */
export default function ScheduleTimeline(props) {
  return props.days.length === 1 ? <DayTimeline {...props} /> : <WeekBoard {...props} />;
}

/* ───────────────────────── shared pieces ───────────────────────── */

function useLaneItems({ blocks, missed, fixedEvents, busy, deadlines, tasksById }) {
  return (lane, from, to) => {
    const inRange = (s, e) => e > from && s < to;
    if (lane.kind === 'events') {
      return [
        ...fixedEvents.filter((ev) => inRange(toMs(ev.start), toMs(ev.end))).map((ev) => ({ type: 'event', key: `ev-${ev.id}`, start: toMs(ev.start), end: toMs(ev.end), ev })),
        ...busy.filter((b) => inRange(toMs(b.start), toMs(b.end))).map((b, i) => ({ type: 'busy', key: `busy-${i}-${b.start}`, start: toMs(b.start), end: toMs(b.end), b })),
      ].sort((a, b) => a.start - b.start);
    }
    const same = (ws) => String(ws) === String(lane.id);
    return [
      ...blocks.filter((b) => same(b.workspaceId) && inRange(toMs(b.start), toMs(b.end))).map((b) => ({ type: 'block', key: `bl-${b.taskId}-${b.start}`, start: toMs(b.start), end: toMs(b.end), b })),
      ...missed
        .filter((m) => same(tasksById.get(String(m.taskId))?.workspace_id) && inRange(toMs(m.start), toMs(m.end)))
        .map((m) => ({ type: 'missed', key: `ms-${m.taskId}-${m.start}`, start: toMs(m.start), end: toMs(m.end), m })),
      ...deadlines.filter((d) => same(d.workspaceId) && toMs(d.at) >= from && toMs(d.at) < to).map((d) => ({ type: 'deadline', key: `dl-${d.taskId}`, start: toMs(d.at), end: toMs(d.at), d })),
    ].sort((a, b) => a.start - b.start);
  };
}

function LaneLabel({ lane, height, className }) {
  const accent = lane.kind === 'space' ? getAccent(lane.color) : null;
  return (
    <div
      className={cn(
        'sticky start-0 z-20 flex items-center gap-2 border-b border-ink-100 bg-white px-3 text-xs font-semibold text-ink-700 dark:border-ink-800 dark:bg-ink-900 dark:text-ink-200',
        className,
      )}
      style={height ? { minHeight: height } : undefined}
    >
      {lane.kind === 'events' ? (
        <CalendarClock className="size-4 shrink-0 text-ink-500 dark:text-ink-400" aria-hidden="true" />
      ) : (
        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: accent.hex }} aria-hidden="true" />
      )}
      <span className="line-clamp-2">{lane.label}</span>
    </div>
  );
}

function TaskCard({ it, lane, ctx, compact = false, showSpace = false, style }) {
  const { tasksById, riskByTask, prepTaskIds, sessionLabel, onSelectTask, timeFmt, dur, t } = ctx;
  const b = it.b;
  const task = tasksById.get(String(b.taskId));
  const assignedIds = (task?.assignees || []).map((assignee) => String(assignee.user_id));
  if (!assignedIds.length && task?.user_id) assignedIds.push(String(task.user_id));
  const assignedPeople = [...new Set(assignedIds)]
    .map((userId) => ({
      id: userId,
      name: userId === String(ctx.currentUserId) ? ctx.currentUserLabel : ctx.assigneeNames?.get(userId),
      avatar: ctx.assigneeAvatars?.get(userId) || '',
      // Initials come from the real name even when the label is "You".
      initialsFrom: ctx.assigneeNames?.get(userId) || '',
    }))
    .filter((person) => person.name);
  const assignedNames = assignedPeople.map((person) => person.name);
  const assigneeLabel = assignedNames.length ? `${t('tasks.assignees.label')}: ${assignedNames.join(', ')}` : '';
  const accent = getAccent(lane.color);
  const risk = riskByTask.get(String(b.taskId));
  const range = `${timeFmt.format(it.start)} – ${timeFmt.format(it.end)}`;
  const label = sessionLabel(b);

  if (showSpace) {
    return (
      <button
        type="button"
        onClick={() => onSelectTask(String(b.taskId))}
        className={cn(
          'group w-full overflow-hidden rounded-xl border border-ink-200 p-2.5 text-start shadow-sm transition hover:-translate-y-px hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 dark:border-ink-700 dark:shadow-none',
          accent.soft,
          risk && 'ring-1 ring-rose-400 dark:ring-rose-500/70',
        )}
        style={{ ...style, borderColor: `${accent.hex}55` }}
        aria-label={t('schedule.timeline.block', { task: task?.title || '', time: range })}
        title={`${task?.title || ''}\n${range}${assigneeLabel ? `\n${assigneeLabel}` : ''}${label ? `\n${label}` : ''}${b.pinned ? `\n${t('planner.pin.pinned')}` : ''}`}
      >
        <span className="flex items-center justify-between gap-1.5">
          <span className={cn('max-w-[65%] truncate rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold', accent.soft, accent.text)}>
            {lane.label}
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {task?.status === 'in_progress' && <span className="size-2 rounded-full bg-sky-500" aria-hidden="true" />}
            {risk && <AlertTriangle className="size-3.5 text-rose-500" aria-hidden="true" />}
            {b.pinned && <Pin className="size-3.5 text-ink-500 dark:text-ink-300" aria-hidden="true" />}
            {prepTaskIds.has(String(b.taskId)) && <Target className="size-3.5 text-brand-600 dark:text-brand-300" aria-hidden="true" />}
            <span className="font-mono text-[10px] tabular-nums text-ink-500 dark:text-ink-300">{dur(b.minutes)}</span>
          </span>
        </span>
        <span className="mt-1.5 block line-clamp-2 text-xs font-semibold leading-snug text-ink-900 dark:text-ink-100">{task?.title}</span>
        <span className="mt-1 block font-mono text-[10px] tabular-nums text-ink-500 dark:text-ink-400" dir="ltr">{range}</span>
        <span className="mt-2 flex items-center border-t border-ink-100 pt-1.5 dark:border-ink-700">
          {assignedPeople.length > 0 ? (
            <AvatarStack people={assignedPeople} />
          ) : (
            <span className="text-[10px] text-ink-500 dark:text-ink-400">{t('tasks.assignees.unassigned')}</span>
          )}
        </span>
        {label && <span className="mt-1 block truncate text-[10px] text-ink-500 dark:text-ink-400">{label}</span>}
      </button>
    );
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={() => onSelectTask(String(b.taskId))}
        className={cn(
          'group h-full w-full overflow-hidden rounded-xl border p-2 text-start shadow-sm transition hover:-translate-y-px hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 dark:shadow-none',
          accent.soft,
          risk && 'ring-1 ring-rose-400 dark:ring-rose-500/70',
        )}
        style={{ ...style, borderColor: `${accent.hex}66` }}
        aria-label={t('schedule.timeline.block', { task: task?.title || '', time: range })}
        title={`${task?.title || ''}\n${range}${assigneeLabel ? `\n${assigneeLabel}` : ''}${label ? `\n${label}` : ''}${b.pinned ? `\n${t('planner.pin.pinned')}` : ''}`}
      >
        <span className="flex min-w-0 items-start justify-between gap-1">
          <span className="line-clamp-2 min-w-0 flex-1 text-xs font-semibold leading-snug text-ink-900 dark:text-ink-100">{task?.title}</span>
          <span className="flex shrink-0 items-center gap-1 text-ink-500 dark:text-ink-300">
            {task?.status === 'in_progress' && <span className="size-1.5 rounded-full bg-sky-500" aria-hidden="true" />}
            {risk && <AlertTriangle className="size-3 text-rose-500" aria-hidden="true" />}
            {b.pinned && <Pin className="size-3" aria-hidden="true" />}
            {prepTaskIds.has(String(b.taskId)) && <Target className="size-3 text-brand-600 dark:text-brand-300" aria-hidden="true" />}
          </span>
        </span>
        <span className="mt-1 block truncate font-mono text-[9px] tabular-nums text-ink-600 dark:text-ink-300" dir="ltr">
          {compactTimeRange(timeFmt, it.start, it.end)} · {dur(b.minutes)}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onSelectTask(String(b.taskId))}
      className={cn(
        'group w-full overflow-hidden rounded-lg border border-ink-100 border-s-4 bg-white px-2.5 py-1.5 text-start shadow-sm transition hover:-translate-y-px hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 dark:border-ink-700/60 dark:bg-ink-800/80 dark:shadow-none',
        risk && 'ring-1 ring-rose-400 dark:ring-rose-500/70',
        compact && 'h-full',
      )}
      style={{ ...style, borderInlineStartColor: accent.hex, backgroundImage: `linear-gradient(${accent.hex}1f, ${accent.hex}1f)` }}
      aria-label={t('schedule.timeline.block', { task: task?.title || '', time: range })}
      title={`${task?.title || ''}\n${range}${assigneeLabel ? `\n${assigneeLabel}` : ''}${label ? `\n${label}` : ''}${b.pinned ? `\n${t('planner.pin.pinned')}` : ''}`}
    >
      <span className="flex items-start gap-1.5">
        <span className="line-clamp-2 min-w-0 flex-1 text-[13px] font-semibold leading-snug text-ink-900 dark:text-ink-100">{task?.title}</span>
        <span className="mt-0.5 flex shrink-0 items-center gap-1 text-ink-500 dark:text-ink-300">
          {task?.status === 'in_progress' && <span className="size-2 rounded-full bg-sky-500" aria-hidden="true" />}
          {risk && <AlertTriangle className="size-3.5 text-rose-500" aria-hidden="true" />}
          {b.pinned && <Pin className="size-3.5" aria-hidden="true" />}
          {prepTaskIds.has(String(b.taskId)) && <Target className="size-3.5" aria-hidden="true" />}
        </span>
      </span>
      <span className={cn('mt-0.5 flex flex-wrap gap-x-1.5 text-[11px] leading-snug text-ink-600 dark:text-ink-300', compact && 'flex-nowrap overflow-hidden whitespace-nowrap')}>
        <span dir="ltr">{range}</span>
        <span className="font-medium text-ink-700 dark:text-ink-200">{dur(b.minutes)}</span>
      </span>
      {showSpace && (
        <span className="mt-1 flex items-center gap-1 text-[11px] font-medium text-ink-600 dark:text-ink-300">
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: accent.hex }} aria-hidden="true" />
          <span className="truncate">{lane.label}</span>
          {label && !compact && <span className="shrink-0 text-ink-500 dark:text-ink-400">· {label}</span>}
        </span>
      )}
      {ctx.scoped && assigneeLabel && (
        <span className="mt-1 block line-clamp-2 break-words text-[10px] leading-snug text-ink-500 dark:text-ink-400" title={assigneeLabel}>
          {assigneeLabel}
        </span>
      )}
      {label && !compact && !showSpace && <span className="block truncate text-[10px] text-ink-500 dark:text-ink-400">{label}</span>}
    </button>
  );
}

/** Overlapping avatars (photo when set, initials otherwise), like the Space cards. */
function AvatarStack({ people, max = 3 }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className="flex items-center -space-x-1.5 rtl:space-x-reverse">
      {shown.map((person) => (
        <span
          key={person.id}
          title={person.name}
          className="relative rounded-full transition-transform duration-200 hover:z-10 hover:-translate-y-0.5"
        >
          <Avatar name={person.initialsFrom || person.name} src={person.avatar} size="sm" className="!size-6 !text-[9px]" />
          <span className="sr-only">{person.name}</span>
        </span>
      ))}
      {extra > 0 && (
        <span className="grid size-6 place-items-center rounded-full bg-ink-100 text-[9px] font-bold text-ink-700 ring-2 ring-white dark:bg-ink-700 dark:text-ink-100 dark:ring-ink-900">
          +{extra}
        </span>
      )}
    </span>
  );
}

function EventCard({ it, ctx, style, compact = false }) {
  const { onSelectEvent, timeFmt, t } = ctx;
  const ev = it.ev;
  const range = `${timeFmt.format(it.start)} – ${timeFmt.format(it.end)}`;
  const creatorId = ev.user_id || ev.created_by || ev.owner_id;
  const creatorName = creatorId ? ctx.assigneeNames?.get(String(creatorId)) : null;
  return (
    <button
      type="button"
      onClick={() => onSelectEvent(ev.id)}
      className={cn(
        'w-full overflow-hidden rounded-xl bg-brand-900 px-2.5 py-2 text-start text-white shadow-sm transition hover:-translate-y-px hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 dark:bg-violet-950 dark:text-ink-50',
        ev.prepState === 'at_risk' && 'ring-2 ring-rose-500',
        compact && 'h-full',
      )}
      style={{ ...style, backgroundColor: '#39236E' }}
      aria-label={t('schedule.timeline.event', { title: ev.title, time: range })}
      title={`${ev.title}\n${range}${ev.location ? `\n${ev.location}` : ''}`}
    >
      <span className="flex items-center gap-1.5">
        <CalendarClock className="size-3.5 shrink-0 text-violet-200" aria-hidden="true" />
        <span className="line-clamp-2 text-[13px] font-semibold leading-snug">{ev.title}</span>
      </span>
      <span className="mt-0.5 block truncate text-[11px] opacity-80">
        <span dir="ltr">{range}</span>
        {ev.location && (
          <>
            {' · '}
            <MapPin className="inline size-3 align-[-2px]" aria-hidden="true" /> {ev.location}
          </>
        )}
      </span>
      {!compact && creatorName && (
        <span className="mt-1.5 flex items-center gap-1.5 border-t border-white/15 pt-1.5 text-[10px] text-violet-100">
          <Avatar name={creatorName} src={ctx.assigneeAvatars?.get(String(creatorId)) || ''} size="sm" className="!size-4 !text-[7px] !ring-0" />
          <span className="truncate">{creatorName}</span>
        </span>
      )}
    </button>
  );
}

function SpaceTeamTasksColumn({ teamTasks = [], tasksById, assigneeNames, onSelectTask, t, dayView = false }) {
  if (!teamTasks.length) return null;
  return (
      <ol className={cn(
        'space-y-2 p-2',
        dayView
          ? 'border-s border-b border-ink-100 dark:border-ink-800'
          : 'min-h-[18rem] border-s border-ink-200 bg-ink-50/40 dark:border-ink-800 dark:bg-ink-900/30',
      )}>
        {teamTasks.map((item) => {
          const task = tasksById.get(String(item.taskId));
          const assigned = (task?.assignees || [])
            .map((assignee) => assigneeNames?.get(String(assignee.user_id)))
            .filter(Boolean);
          const creator = task?.user_id ? assigneeNames?.get(String(task.user_id)) : null;
          const names = assigned.length ? assigned : creator ? [creator] : [];
          const assignmentLabel = names.length ? names.join(', ')
            : item.assignees > 0 ? t('tasks.assignees.teammates.people', { n: item.assignees })
              : t('tasks.assignees.unassigned');
          return (
            <li key={item.taskId} className="rounded-xl border border-ink-200 bg-white px-2.5 py-2 shadow-sm dark:border-ink-700 dark:bg-ink-800">
              <button type="button" onClick={() => onSelectTask(String(item.taskId))} className="block w-full text-start">
                <span className="block break-words text-xs font-semibold text-ink-800 dark:text-ink-100">{item.title}</span>
                <span className="mt-1 block break-words text-[10px] leading-snug text-ink-600 dark:text-ink-300">
                  {t(`tasks.status.${item.taskStatus}`)} · {assignmentLabel}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
  );
}

function SpaceTaskDueCard({ item, tasksById, assigneeNames, onSelectTask, t }) {
  const task = tasksById.get(String(item.taskId));
  const assigned = (task?.assignees || [])
    .map((assignee) => assigneeNames?.get(String(assignee.user_id)))
    .filter(Boolean);
  const creator = task?.user_id ? assigneeNames?.get(String(task.user_id)) : null;
  const assignees = assigned.length ? assigned.join(', ')
    : creator || (item.assignees > 0 ? t('tasks.assignees.teammates.people', { n: item.assignees }) : t('tasks.assignees.unassigned'));

  return (
    <li key={item.taskId}>
      <button
        type="button"
        onClick={() => onSelectTask(String(item.taskId))}
        className="block w-full rounded-xl border border-ink-200 bg-white px-2.5 py-2 text-start shadow-sm transition hover:-translate-y-px hover:shadow-md dark:border-ink-700 dark:bg-ink-800 dark:hover:bg-ink-850"
      >
        <span className="mb-1 inline-flex rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
          {t('schedule.timeline.spaceTaskDue')}
        </span>
        <span className="block truncate text-xs font-semibold text-ink-800 dark:text-ink-100">{item.title}</span>
        <span className="mt-0.5 block break-words text-[10px] leading-snug text-ink-600 dark:text-ink-300">
          {t(`tasks.status.${item.taskStatus}`)} · {assignees}
        </span>
      </button>
    </li>
  );
}

/* ───────────────────────── week ───────────────────────── */

function WeekBoard(props) {
  const { days, availability, now, lanes, timeFmt, dayFmt, t, onOpenDay } = props;
  const laneItems = useLaneItems(props);
  const todayIndex = days.findIndex((d) => now >= d.startMs && now < d.endMs);
  const ctx = props;
  const ORDER = { event: 0, busy: 1, missed: 2, block: 3, deadline: 4 };
  const teamTasksByDay = days.map((day) => props.teamTasks.filter((item) => {
    const deadline = toMs(item.deadline);
    return deadline !== null && deadline >= day.startMs && deadline < day.endMs;
  }));
  const datedTaskIds = new Set(teamTasksByDay.flat().map((item) => String(item.taskId)));
  const tasksWithoutVisibleDate = props.teamTasks.filter((item) => !datedTaskIds.has(String(item.taskId)));

  // One column per day: everything from every Space in time order, top to bottom.
  const columns = days.map((day) => {
    const items = lanes
      .flatMap((lane) => laneItems(lane, day.startMs, day.endMs).map((it) => ({ ...it, lane })))
      .sort((a, b) => a.start - b.start || ORDER[a.type] - ORDER[b.type]);
    const working = (availability.days[day.weekday] || []).length > 0;
    return { day, items, collapsed: !working && items.length === 0 };
  });
  const hasOtherTasks = tasksWithoutVisibleDate.length > 0;
  const template = Array.from({ length: columns.length + Number(hasOtherTasks) }, () => 'minmax(11rem,1fr)').join(' ');
  const minWidth = (columns.length + Number(hasOtherTasks)) * 176;

  return (
    <div className="overflow-x-auto rounded-2xl border border-ink-200 bg-white dark:border-ink-800 dark:bg-ink-900" role="region" aria-label={t('schedule.timeline.label')} tabIndex={0}>
      <div className="grid" style={{ gridTemplateColumns: template, minWidth }}>
        {columns.map(({ day, collapsed }, d) => {
          const today = d === todayIndex;
          return (
            <button
              key={day.startMs}
              type="button"
              onClick={() => onOpenDay?.(day)}
              title={t('schedule.timeline.openDay')}
              className={cn(
                'flex min-h-14 flex-col items-center justify-center gap-0.5 border-b border-ink-200 py-2 text-xs transition hover:bg-ink-50 dark:border-ink-800 dark:hover:bg-ink-800/50',
                d > 0 && 'border-s',
                today && 'bg-violet-50 dark:bg-brand-500/10',
              )}
              aria-current={today ? 'date' : undefined}
            >
              <span className={cn('rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold', today ? 'bg-brand-900 text-white' : collapsed ? 'text-ink-400 dark:text-ink-500' : 'text-ink-700 dark:text-ink-200')}>
                {dayFmt.format(day.startMs + 12 * 60 * MINUTE_MS)}
              </span>
              {collapsed && <span className="text-[10px] text-ink-400 dark:text-ink-500">{t('schedule.timeline.dayOff')}</span>}
            </button>
          );
        })}
        {hasOtherTasks && (
          <div className="flex min-h-14 items-center justify-center border-b border-s border-ink-200 px-2 py-2 text-center text-xs font-semibold text-ink-700 dark:border-ink-800 dark:text-ink-200">
            {t('schedule.timeline.otherTasksColumn')}
          </div>
        )}

        {columns.map(({ day, items, collapsed }, d) => (
          <ol
            key={`col-${day.startMs}`}
            className={cn('min-h-[18rem] space-y-2 border-ink-200 p-2 dark:border-ink-800', d > 0 && 'border-s', d === todayIndex && 'bg-violet-50/40 dark:bg-brand-500/5')}
            style={collapsed ? { backgroundImage: HATCH } : undefined}
          >
            {items.map((it) => {
              let node;
              if (it.type === 'event') node = <EventCard it={it} ctx={ctx} />;
              else if (it.type === 'block') node = <TaskCard it={it} lane={it.lane} ctx={ctx} showSpace />;
              else if (it.type === 'busy') {
                const label = it.b.inScope && it.b.title ? it.b.title : t('schedule.timeline.busy');
                node = (
                  <div className="rounded-lg border border-dashed border-ink-300 px-2.5 py-1 text-[11px] text-ink-500 dark:border-ink-600 dark:text-ink-400">
                    <span className="block truncate font-medium">{label}</span>
                    <span dir="ltr">{timeFmt.format(it.start)} – {timeFmt.format(it.end)}</span>
                  </div>
                );
              } else if (it.type === 'missed') {
                node = (
                  <div className="rounded-lg border border-dashed border-rose-400/80 px-2.5 py-1 text-[11px] text-rose-600 dark:border-rose-500/60 dark:text-rose-300">
                    <span className="block truncate">{t('schedule.timeline.missed', { task: props.tasksById.get(String(it.m.taskId))?.title || '' })}</span>
                  </div>
                );
              } else {
                node = (
                  <div className="flex items-start gap-1.5 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                    <Flag className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                    <span className="line-clamp-2">{t('schedule.timeline.deadline', { task: it.d.title, time: timeFmt.format(it.start) })}</span>
                  </div>
                );
              }
              return <li key={it.key}>{node}</li>;
            })}
            {teamTasksByDay[d].map((item) => (
              <SpaceTaskDueCard key={item.taskId} item={item} {...props} />
            ))}
          </ol>
        ))}
        {hasOtherTasks && <SpaceTeamTasksColumn {...props} teamTasks={tasksWithoutVisibleDate} />}
      </div>
    </div>
  );
}

/* ───────────────────────── day ───────────────────────── */

function DayTimeline(props) {
  const { days, availability, now, lanes, blocks, fixedEvents, busy, timeFmt, t } = props;
  const day = days[0];
  const teamTasksDueToday = props.teamTasks.filter((item) => {
    const deadline = toMs(item.deadline);
    return deadline !== null && deadline >= day.startMs && deadline < day.endMs;
  });
  const dueTodayIds = new Set(teamTasksDueToday.map((item) => String(item.taskId)));
  const otherTeamTasks = props.teamTasks.filter((item) => !dueTodayIds.has(String(item.taskId)));
  const tz = availability.timeZone;
  const laneItems = useLaneItems(props);
  const ctx = props;

  // Visible hours: working hours plus anything in this day, whole hours.
  const [winStart, winEnd] = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const r of availability.days[day.weekday] || []) {
      lo = Math.min(lo, r.start);
      hi = Math.max(hi, r.end);
    }
    for (const x of [...blocks, ...fixedEvents, ...busy]) {
      const s = toMs(x.start);
      const e = toMs(x.end);
      if (s === null || e === null || e <= day.startMs || s >= day.endMs) continue;
      lo = Math.min(lo, s <= day.startMs ? 0 : minuteOfDay(s, tz));
      hi = Math.max(hi, e >= day.endMs ? 1440 : minuteOfDay(e, tz) || 1440);
    }
    if (!Number.isFinite(lo)) [lo, hi] = [9 * 60, 17 * 60];
    lo = Math.max(0, Math.floor(lo / 60) * 60);
    hi = Math.min(1440, Math.ceil(hi / 60) * 60);
    if (hi - lo < 6 * 60) hi = Math.min(1440, lo + 6 * 60);
    return [lo, hi];
  }, [availability, day, blocks, fixedEvents, busy, tz]);
  const width = ((winEnd - winStart) / 60) * PX_PER_HOUR;
  const x = (ms) => {
    const m = ms <= day.startMs ? 0 : ms >= day.endMs ? 1440 : minuteOfDay(ms, tz);
    return ((Math.min(Math.max(m, winStart), winEnd) - winStart) / 60) * PX_PER_HOUR;
  };

  const ticks = [];
  for (let m = winStart; m < winEnd; m += 60) ticks.push(m);
  const work = availability.days[day.weekday] || [];
  const off = [];
  let cursor = winStart;
  for (const r of work) {
    if (r.start > cursor) off.push([cursor, Math.min(r.start, winEnd)]);
    cursor = Math.max(cursor, r.end);
  }
  if (cursor < winEnd) off.push([cursor, winEnd]);
  const breaks = work.length ? availability.breaks.filter((b) => b.end > winStart && b.start < winEnd) : [];
  const timeOff = availability.unavailable.filter((u) => u.end > day.startMs && u.start < day.endMs);
  const mx = (m) => ((Math.min(Math.max(m, winStart), winEnd) - winStart) / 60) * PX_PER_HOUR;
  const nowX = now >= day.startMs && now < day.endMs ? x(now) : null;

  // Open at the first planned work (or the start of working hours), not at midnight.
  const scroller = useRef(null);
  const firstWork = blocks.map((b) => toMs(b.start)).filter((ms) => ms >= day.startMs && ms < day.endMs).sort((a, b) => a - b)[0];
  const focusX = firstWork !== undefined ? x(firstWork) : work.length ? mx(work[0].start) : nowX ?? 0;
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === 'rtl';
    el.scrollLeft = (rtl ? -1 : 1) * Math.max(0, focusX - 24);
  }, [day.startMs, focusX]);

  return (
    <div ref={scroller} className="overflow-x-auto rounded-xl border border-ink-100 dark:border-ink-800" role="region" aria-label={t('schedule.timeline.label')} tabIndex={0}>
      <div className="grid" style={{ gridTemplateColumns: `9rem ${width}px`, width: `calc(9rem + ${width}px)`, minWidth: '100%' }}>
        <div className="sticky start-0 z-30 border-b border-ink-100 bg-white dark:border-ink-800 dark:bg-ink-900" />
        <div className="relative h-9 border-b border-ink-100 dark:border-ink-800">
          {ticks.map((m) => (
            <span key={m} dir="ltr" className="absolute top-1/2 -translate-y-1/2 ps-2 text-[11px] font-medium text-ink-500 dark:text-ink-400" style={{ insetInlineStart: mx(m) }}>
              {timeFmt.format(day.startMs + m * MINUTE_MS)}
            </span>
          ))}
        </div>

        {lanes.map((lane) => {
          const items = laneItems(lane, day.startMs, day.endMs);
          return [
            <LaneLabel key={`${lane.id}-label`} lane={lane} height={DAY_LANE_H} />,
            <div key={`${lane.id}-lane`} className="relative border-b border-ink-100 dark:border-ink-800" style={{ height: DAY_LANE_H }}>
              {ticks.map((m) => (
                <div key={m} className="absolute inset-y-0 border-s border-ink-100 dark:border-ink-800" style={{ insetInlineStart: mx(m) }} aria-hidden="true" />
              ))}
              {off.map(([a, b]) => (
                <div key={`off-${a}`} className="absolute inset-y-0" style={{ insetInlineStart: mx(a), width: mx(b) - mx(a), backgroundImage: HATCH }} aria-hidden="true" />
              ))}
              {breaks.map((b) => (
                <div key={`br-${b.start}`} className="absolute inset-y-0 bg-ink-100/70 dark:bg-ink-800/70" style={{ insetInlineStart: mx(b.start), width: mx(b.end) - mx(b.start) }} aria-hidden="true" />
              ))}
              {timeOff.map((u) => (
                <div key={`to-${u.start}`} className="absolute inset-y-0 bg-ink-200/40 dark:bg-ink-700/40" style={{ insetInlineStart: x(u.start), width: x(u.end) - x(u.start), backgroundImage: HATCH }} aria-hidden="true" />
              ))}
              {items.map((it) => {
                const left = x(it.start);
                const w = Math.max(x(it.end) - left - 3, 56);
                const style = { position: 'absolute', top: 6, bottom: 6, insetInlineStart: left + 1, width: w };
                if (it.type === 'event') return <div key={it.key} style={style} className="z-20"><EventCard it={it} ctx={ctx} compact /></div>;
                if (it.type === 'block') return <div key={it.key} style={style} className="z-20"><TaskCard it={it} lane={lane} ctx={ctx} compact /></div>;
                if (it.type === 'busy') {
                  return (
                    <div key={it.key} style={style} className="z-10 overflow-hidden rounded-lg border border-dashed border-ink-300 px-2 py-1 text-[11px] text-ink-500 dark:border-ink-600 dark:text-ink-400">
                      <span className="block truncate font-medium">{it.b.inScope && it.b.title ? it.b.title : t('schedule.timeline.busy')}</span>
                    </div>
                  );
                }
                if (it.type === 'missed') {
                  return <div key={it.key} style={style} className="z-10 rounded-lg border border-dashed border-rose-400/80 dark:border-rose-500/60" title={t('schedule.timeline.missed', { task: props.tasksById.get(String(it.m.taskId))?.title || '' })} />;
                }
                return (
                  <div key={it.key} className="absolute inset-y-0 z-30 border-s-2 border-rose-500" style={{ insetInlineStart: left }} title={t('schedule.timeline.deadline', { task: it.d.title, time: timeFmt.format(it.start) })}>
                    <Flag className="absolute -top-0.5 start-0.5 size-3.5 text-rose-500" aria-hidden="true" />
                    <span className="sr-only">{t('schedule.timeline.deadline', { task: it.d.title, time: timeFmt.format(it.start) })}</span>
                  </div>
                );
              })}
              {nowX !== null && <div className="pointer-events-none absolute inset-y-0 z-30 border-s-2 border-brand-500" style={{ insetInlineStart: nowX }} aria-hidden="true" />}
            </div>,
          ];
        })}
        {teamTasksDueToday.length > 0 && (
          <>
            <div className="sticky start-0 z-20 flex items-center border-b border-ink-100 bg-white px-3 text-xs font-semibold text-ink-700 dark:border-ink-800 dark:bg-ink-900 dark:text-ink-200">
              {t('schedule.timeline.spaceTasksTitle')}
            </div>
            <ol className="space-y-2 border-b border-ink-100 p-2 dark:border-ink-800">
              {teamTasksDueToday.map((item) => (
                <SpaceTaskDueCard key={item.taskId} item={item} {...props} />
              ))}
            </ol>
          </>
        )}
        {otherTeamTasks.length > 0 && (
          <>
            <div className="sticky start-0 z-20 flex items-center border-b border-ink-100 bg-white px-3 text-xs font-semibold text-ink-700 dark:border-ink-800 dark:bg-ink-900 dark:text-ink-200">
              {t('schedule.timeline.otherTasksColumn')}
            </div>
            <SpaceTeamTasksColumn {...props} teamTasks={otherTeamTasks} dayView />
          </>
        )}
      </div>
    </div>
  );
}
