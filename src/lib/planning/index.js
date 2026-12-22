/**
 * MultiSpace · Planning engine (Phase 1)
 * Pure, framework-free planning on real time. The legacy CPU-style simulator in
 * src/lib/scheduling stays available until this engine is verified in the UI.
 */
export { buildPlan, DEFAULT_RESERVE_PERCENT, DEFAULT_SESSION_MINUTES, BALANCES, PLAN_DEFAULTS, RESERVE_PERCENTS, SESSION_LENGTHS, TASK_SESSIONS, planRangeEnd } from './planner.js';
export { PLACEMENT_BLOCKERS, checkPlacement, pinsToReplace, swapTimes } from './placement.js';
export { groupPrepLinks, prepCutoff, prepLinkIssue, summarizePreparation } from './preparation.js';
export {
  AVAILABILITY_STORAGE_KEY,
  availabilityStorageKey,
  buildFreeSlots,
  calendarDayHours,
  dayHours,
  defaultAvailability,
  discardLegacyAvailability,
  hasStoredAvailability,
  loadAvailability,
  normalizeAvailability,
  rangesWithBreaks,
  saveAvailability,
  subtractIntervals,
} from './availability.js';
export { DEFAULT_EVENT_MINUTES, eventMinutes, importantEventsToBusy } from './busy.js';
export { factsOfBaselines, mayTakeTimes, planFacts, planView, withoutCoveredSuggestions } from './accountPlan.js';
export { BASELINE_VERSION, baselineKeepBlocks, baselineOfTasks, createBaseline, diffBaseline, isValidBaseline, relocateBaseline, withPartBaseline } from './baseline.js';
export {
  MANUAL_PRESET,
  SESSIONS_VERSION,
  describeSession,
  finishedNow,
  isValidSessions,
  manualSecondsToAdd,
  minutesLeft,
  moveSessions,
  pinsLeft,
  sessionKeepBlocks,
  sessionManualKey,
  sessionOfKey,
  sessionTimerKey,
  sessionsFromBaseline,
  syncSessions,
  unfinishedSessions,
  withUnsavedWork,
  workedInSessions,
} from './sessions.js';
export { giveBackRoom, growOwnSession, makeRoom, placeInGap, sessionAtWork, sessionPlace, timerFit } from './focusRoom.js';
export { DAY_MS, MINUTE_MS, defaultTimeZone, fromZonedInput, localDates, parseClock, toMs, toZonedInput, zonedParts, zonedTimeToUtc } from './time.js';
export { buildBoardAxis, foldHours, othersOnTask } from './boardAxis.js';
