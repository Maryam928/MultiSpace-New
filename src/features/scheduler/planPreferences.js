/**
 * How this person likes to work: one sitting or several, session length, even days or
 * finishing early, and the time kept free. Saved in their account (profiles.ui_preferences)
 * so every device follows it, with a copy per account on this device.
 */
import {
  BALANCES,
  DEFAULT_RESERVE_PERCENT,
  DEFAULT_SESSION_MINUTES,
  PLAN_DEFAULTS,
  RESERVE_PERCENTS,
  SESSIONS_VERSION,
  SESSION_LENGTHS,
  TASK_SESSIONS,
  isValidBaseline,
  isValidSessions,
  relocateBaseline,
  sessionsFromBaseline,
} from '../../lib/planning/index.js';

const FIELDS = {
  taskSessions: { allowed: TASK_SESSIONS, fallback: PLAN_DEFAULTS.taskSessions },
  sessionMinutes: { allowed: SESSION_LENGTHS, fallback: DEFAULT_SESSION_MINUTES },
  balance: { allowed: BALANCES, fallback: PLAN_DEFAULTS.balance },
  reservePercent: { allowed: RESERVE_PERCENTS, fallback: DEFAULT_RESERVE_PERCENT },
};
export const planPreferencesKey = (userId) => `ms-schedule-work:${userId}`;

/** Known values only; anything missing or unknown takes its default. */
export function normalizePlanPreferences(value) {
  return Object.fromEntries(Object.entries(FIELDS).map(([name, { allowed, fallback }]) => [name, allowed.includes(value?.[name]) ? value[name] : fallback]));
}

/** This device's copy for one account, or what it had chosen before these settings existed. */
export function readPlanPreferences(userId, storage = globalThis.localStorage) {
  if (!userId) return normalizePlanPreferences(null);
  try {
    const saved = storage?.getItem(planPreferencesKey(userId));
    if (saved) return normalizePlanPreferences(JSON.parse(saved));
    const old = (key) => storage?.getItem(`ms-schedule-${key}:${userId}`);
    const minutes = old('session');
    const reserve = old('reserve');
    return normalizePlanPreferences({
      taskSessions: old('style') === 'spread' ? 'split' : 'smart',
      sessionMinutes: minutes ? Number(minutes) : null,
      reservePercent: reserve ? Number(reserve) : null,
    });
  } catch {
    return normalizePlanPreferences(null);
  }
}

export function savePlanPreferences(userId, value, storage = globalThis.localStorage) {
  if (!userId) return;
  try {
    storage?.setItem(planPreferencesKey(userId), JSON.stringify(normalizePlanPreferences(value)));
  } catch {
    /* the account copy is enough */
  }
}

export const planSessionsKey = (userId) => `ms-planning-sessions:${userId}`;
export const planBaselineKey = (userId, scope = 'all') => `ms-planning-baseline:${userId}:${scope}`;

/**
 * The sessions of this account on this device: one list for the whole schedule and for
 * each Space. A plan accepted before sessions were remembered is where they start from.
 */
export function readPlanSessions(userId, scope = 'all', storage = globalThis.localStorage) {
  if (!userId) return [];
  const read = (key) => {
    try {
      return JSON.parse(storage?.getItem(key) || 'null');
    } catch {
      return null;
    }
  };
  const saved = read(planSessionsKey(userId));
  if (isValidSessions(saved)) return saved.sessions;
  const baseline = [read(planBaselineKey(userId)), read(planBaselineKey(userId, scope))].find(isValidBaseline);
  return baseline ? sessionsFromBaseline(baseline, userId) : [];
}

const readJson = (storage, key) => {
  try {
    return JSON.parse(storage?.getItem(key) || 'null');
  } catch {
    return null;
  }
};

/** What the sessions were last settled with (see planFacts), for the account or an Isolated Space. */
export function readPlanFacts(userId, group = 'account', storage = globalThis.localStorage) {
  const saved = userId ? readJson(storage, planSessionsKey(userId)) : null;
  return (isValidSessions(saved) && saved.facts?.[group]) || null;
}

/** Said in this tab after the sessions change (other tabs hear about it from the storage itself). */
export const PLAN_SESSIONS_EVENT = 'ms:plan-sessions-changed';

export function savePlanSessions(userId, sessions, storage = globalThis.localStorage, source = null, facts = null) {
  try {
    const kept = { ...readJson(storage, planSessionsKey(userId))?.facts, ...facts };
    if (userId) storage?.setItem(planSessionsKey(userId), JSON.stringify({ version: SESSIONS_VERSION, sessions, ...(Object.keys(kept).length ? { facts: kept } : {}) }));
  } catch {
    /* storage full or blocked: keep them for this visit only */
  }
  if (userId && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PLAN_SESSIONS_EVENT, { detail: { userId, source } }));
}

/** Whether these are still the saved sessions. */
export function isCurrentPlan(userId, sessions, storage = globalThis.localStorage) {
  const saved = readJson(storage, planSessionsKey(userId));
  return !isValidSessions(saved) || JSON.stringify(saved.sessions) === JSON.stringify(sessions);
}

/**
 * The one way a page or the timer changes the sessions by itself: `next` was worked out from
 * `base`, so when something else saved in between nothing is written and it is worked out
 * again. That way no page can bring back an old list over a newer one.
 * @returns {boolean} whether it was saved
 */
export function commitPlanSessions(userId, base, next, { source = null, facts = null, storage = globalThis.localStorage } = {}) {
  if (!userId || !isCurrentPlan(userId, base, storage)) return false;
  savePlanSessions(userId, next, storage, source, facts);
  return true;
}

const baselinePrefix = (userId) => `ms-planning-baseline:${userId}:`;

/** Every accepted plan of this account on this device: scope -> baseline. */
export function readPlanBaselines(userId, storage = globalThis.localStorage) {
  if (!userId) return {};
  try {
    return Object.fromEntries(Object.keys(storage || {})
      .filter((key) => key.startsWith(baselinePrefix(userId)))
      .map((key) => [key.slice(baselinePrefix(userId).length), readJson(storage, key)])
      .filter(([, value]) => isValidBaseline(value)));
  } catch {
    return {};
  }
}

/** Saves some of them; null removes one. */
export function savePlanBaselines(userId, changes, storage = globalThis.localStorage) {
  for (const [scope, value] of Object.entries(userId ? changes : {})) {
    try {
      if (value) storage?.setItem(planBaselineKey(userId, scope), JSON.stringify(value));
      else storage?.removeItem(planBaselineKey(userId, scope));
    } catch {
      /* storage full or blocked: kept for this visit only */
    }
  }
}

/**
 * The accepted plans of this account follow sessions the timer moved, and time added to a
 * task, so neither is reported back as something that changed.
 */
export function updateStoredBaselines(userId, { moves = [], taskId = null, addMinutes = 0 }, storage = globalThis.localStorage) {
  try {
    // Time added on the timer is not a reason to take times from others later.
    const saved = taskId && addMinutes ? readJson(storage, planSessionsKey(userId)) : null;
    const groups = Object.values(saved?.facts || {}).filter((g) => g.tasks?.[taskId]);
    groups.forEach((g) => { g.tasks[taskId].minutes += addMinutes; });
    if (groups.length) storage.setItem(planSessionsKey(userId), JSON.stringify(saved));
    const keys = Object.keys(storage || {}).filter((key) => key.startsWith(`ms-planning-baseline:${userId}:`));
    for (const key of keys) {
      const baseline = JSON.parse(storage.getItem(key) || 'null');
      if (!isValidBaseline(baseline)) continue;
      const known = moves.filter((m) => baseline.blocks.some((b) => String(b.taskId) === String(m.taskId) && Date.parse(b.start) <= Date.parse(m.from) && Date.parse(b.end) > Date.parse(m.from)));
      const next = relocateBaseline(baseline, known);
      const task = taskId ? next.tasks[taskId] : null;
      const tasks = task && addMinutes ? { ...next.tasks, [taskId]: { ...task, estimated_minutes: task.estimated_minutes + addMinutes } } : next.tasks;
      if (next !== baseline || tasks !== next.tasks) storage.setItem(key, JSON.stringify({ ...next, tasks }));
    }
  } catch {
    /* the plan simply says what changed */
  }
}
