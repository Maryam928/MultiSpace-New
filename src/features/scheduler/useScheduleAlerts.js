/**
 * Schedule notifications, worked out in the browser from the same planning engine
 * the Schedule uses (nothing is stored). Each alert id includes the facts it is
 * about, so an unchanged situation keeps the same id and stays "read", while a real
 * change (more unscheduled work, a moved event) shows up once as a new alert.
 */
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspaces } from '../../contexts/WorkspaceContext';
import { listEventPrepLinks, listImportantEvents } from '../../services/importantEvents.service';
import {
  DAY_MS,
  MINUTE_MS,
  buildPlan,
  finishedNow,
  groupPrepLinks,
  importantEventsToBusy,
  loadAvailability,
  mayTakeTimes,
  pinsLeft,
  planFacts,
  planRangeEnd,
  sessionKeepBlocks,
  summarizePreparation,
  toMs,
} from '../../lib/planning';
import { withoutSpaces } from '../../lib/spacePreferences';
import { listPinnedBlocks } from '../../services/planningLinks.service';
import { personalTaskView } from '../../lib/taskAssignees';
import { readPlanFacts, readPlanSessions } from './planPreferences';
import { usePlanPreferences } from './usePlanPreferences';
import { formatDurationLabel } from './schedulerHelpers';

const REFRESH_MS = 10 * 60 * 1000;
const ACTIVE = (e) => !['cancelled', 'canceled', 'completed', 'done'].includes(String(e.status || '').toLowerCase());
const SCHEDULE_URL = '/app/schedule';

/**
 * @param {Array} tasks  the tasks of the general plan (WorkspaceContext planningTasks)
 * @param {(key:string, vars?:object)=>string} t
 * @param {string} lang
 * @param {boolean} enabled  the user's "deadline reminders" preference
 * @param {Set<string>|null} excludedSpaceIds  Spaces left out of the general plan
 */
export function useScheduleAlerts(tasks, t, lang, enabled = true, excludedSpaceIds = null) {
  const { user } = useAuth();
  const userId = user?.id || null;
  const { taskLinks } = useWorkspaces();
  const dependencies = taskLinks.list;
  const [events, setEvents] = useState([]);
  const [links, setLinks] = useState([]);
  const [pins, setPins] = useState([]);
  const [now, setNow] = useState(() => Date.now());
  const [preferences] = usePlanPreferences(userId);

  useEffect(() => {
    if (!userId || !enabled) return undefined;
    let active = true;
    const load = async () => {
      const [ev, ln, pinned] = await Promise.all([listImportantEvents(null), listEventPrepLinks(), listPinnedBlocks(userId)]);
      if (!active) return;
      setEvents(ev.error ? [] : ev.data || []);
      setLinks(ln.data || []);
      setPins(pinned.data || []);
      setNow(Date.now());
    };
    load();
    const id = setInterval(load, REFRESH_MS);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [userId, enabled]);

  return useMemo(() => {
    if (!userId || !enabled) return [];
    const dur = (m) => formatDurationLabel(m, lang);
    const mine = withoutSpaces(events, excludedSpaceIds).filter((e) => e.user_id === userId || e.workspace_id);
    const sessions = readPlanSessions(userId);
    const availability = loadAvailability(userId);
    const personal = tasks.flatMap((task) => personalTaskView(task, userId) || []);
    const plan = buildPlan(tasks, {
      now,
      // The same rule as the Schedule, so an alert is about the plan the person sees there.
      mayTake: mayTakeTimes(planFacts(personal, { now, availability, events: mine, pins, dependencies, prepLinks: links }), readPlanFacts(userId)),
      availability,
      rangeEnd: planRangeEnd(now, availability),
      busy: [...importantEventsToBusy(mine), ...finishedNow(sessions, now)],
      userId,
      events: mine,
      eventPrep: links,
      dependencies,
      pinnedBlocks: pinsLeft(pins, sessions),
      keepBlocks: sessionKeepBlocks(sessions, now),
      holdCurrent: true,
      ...preferences,
    });
    const byEvent = groupPrepLinks(links);
    const out = [];
    const stamp = new Date(now).toISOString();

    for (const e of mine.filter(ACTIVE)) {
      const start = toMs(e.starts_at);
      if (start === null || start <= now) continue;
      const prep = summarizePreparation(e, tasks, byEvent.get(String(e.id)) || [], plan, now);
      const hours = Math.max(1, Math.round((start - now) / (60 * MINUTE_MS)));
      if (prep.state === 'at_risk' && start - now <= 14 * DAY_MS) {
        out.push({
          id: `sched-prep-risk-${e.id}-${e.starts_at}-${prep.unscheduledMinutes}-${prep.needsEstimate}`,
          type: 'overdue',
          title: prep.unscheduledMinutes > 0
            ? t('schedule.notify.prepRisk', { event: e.title, time: dur(prep.unscheduledMinutes) })
            : t('schedule.notify.prepEstimate', { event: e.title, n: prep.needsEstimate }),
          to: SCHEDULE_URL,
          created_at: stamp,
        });
      } else if (prep.openCount > 0 && start - now <= 3 * DAY_MS) {
        out.push({
          id: `sched-prep-open-${e.id}-${e.starts_at}-${prep.openCount}`,
          type: 'deadline',
          title: t('schedule.notify.prepOpen', { event: e.title, n: prep.openCount, time: dur(prep.remainingMinutes) }),
          to: SCHEDULE_URL,
          created_at: stamp,
        });
      }
      if (start - now <= DAY_MS) {
        out.push({
          id: `sched-event-soon-${e.id}-${e.starts_at}`,
          type: 'deadline',
          title: t('schedule.notify.eventSoon', { event: e.title, n: hours }),
          to: SCHEDULE_URL,
          created_at: stamp,
        });
      }
    }

    const titleOf = (id) => tasks.find((x) => String(x.id) === String(id))?.title || '';
    for (const w of plan.warnings) {
      if (w.type === 'deadline_infeasible' && toMs(w.deadline) - now <= 7 * DAY_MS) {
        out.push({
          id: `sched-dl-infeasible-${w.taskId}-${w.deadline}`,
          type: 'overdue',
          title: t('schedule.notify.deadlineInfeasible', { task: titleOf(w.taskId), time: dur(w.neededMinutes - w.availableMinutes) }),
          to: SCHEDULE_URL,
          created_at: stamp,
        });
      } else if (w.type === 'pinned_conflict') {
        out.push({
          id: `sched-conflict-${w.pinId || w.taskId}-${w.start}`,
          type: 'overdue',
          title: t('schedule.notify.conflict', { task: titleOf(w.taskId) }),
          to: SCHEDULE_URL,
          created_at: stamp,
        });
      }
    }

    const unplaced = plan.tasks.filter((r) => (r.outcome === 'unscheduled' || r.outcome === 'partial') && toMs(r.earliestStart) < toMs(plan.horizon.end));
    if (unplaced.length) {
      const ids = unplaced.map((r) => r.taskId).sort().join(',');
      out.push({
        id: `sched-unscheduled-${ids}`,
        type: 'info',
        title: t('schedule.notify.unscheduled', { n: unplaced.length }),
        to: SCHEDULE_URL,
        created_at: stamp,
      });
    }
    return out;
  }, [userId, enabled, events, excludedSpaceIds, links, pins, dependencies, tasks, now, t, lang]);
}
