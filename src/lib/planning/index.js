/**
 * MultiSpace · Planning engine (Phase 1)
 * Pure, framework-free planning on real time. The legacy CPU-style simulator in
 * src/lib/scheduling stays available until this engine is verified in the UI.
 */
export { buildPlan, PLAN_DEFAULTS, PLAN_STYLES, SPREAD_DAILY_CAP } from './planner.js';
export { groupPrepLinks, prepCutoff, summarizePreparation } from './preparation.js';
export {
  AVAILABILITY_STORAGE_KEY,
  availabilityStorageKey,
  buildFreeSlots,
  defaultAvailability,
  discardLegacyAvailability,
  hasStoredAvailability,
  loadAvailability,
  normalizeAvailability,
  saveAvailability,
  subtractIntervals,
} from './availability.js';
export { calendarViewToBusy, importantEventsToBusy } from './busy.js';
export { BASELINE_VERSION, baselineKeepBlocks, createBaseline, diffBaseline, isValidBaseline } from './baseline.js';
export { DAY_MS, MINUTE_MS, defaultTimeZone, localDates, toMs, zonedParts, zonedTimeToUtc } from './time.js';
