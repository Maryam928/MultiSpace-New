/**
 * MultiSpace · Planning engine (Phase 1)
 * Pure, framework-free planning on real time. The legacy CPU-style simulator in
 * src/lib/scheduling stays available until this engine is verified in the UI.
 */
export { buildPlan, PLAN_DEFAULTS, PLAN_STYLES, SPREAD_DAILY_CAP } from './planner.js';
export { PLACEMENT_BLOCKERS, checkPlacement, pinsToReplace, swapTimes } from './placement.js';
export { groupPrepLinks, prepCutoff, prepLinkIssue, summarizePreparation } from './preparation.js';
export {
  AVAILABILITY_STORAGE_KEY,
  availabilityStorageKey,
  buildFreeSlots,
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
export { DEFAULT_EVENT_MINUTES, calendarViewToBusy, eventMinutes, importantEventsToBusy } from './busy.js';
export { BASELINE_VERSION, baselineKeepBlocks, createBaseline, diffBaseline, isValidBaseline, relocateBaseline } from './baseline.js';
export { DAY_MS, MINUTE_MS, defaultTimeZone, fromZonedInput, localDates, parseClock, toMs, toZonedInput, zonedParts, zonedTimeToUtc } from './time.js';
export { buildBoardAxis, foldHours, othersOnTask } from './boardAxis.js';
