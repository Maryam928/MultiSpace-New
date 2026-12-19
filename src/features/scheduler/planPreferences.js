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

export function savePlanSessions(userId, sessions, storage = globalThis.localStorage) {
  try {
    if (userId) storage?.setItem(planSessionsKey(userId), JSON.stringify({ version: SESSIONS_VERSION, sessions }));
  } catch {
    /* storage full or blocked: keep them for this visit only */
  }
}
