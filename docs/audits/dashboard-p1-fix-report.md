# Dashboard P1 fixes: report

**Date:** 2026-12-15

**Inputs:**
- `dashboard-audit-2026-12-15.md`
- `dashboard-p1-fix-plan.md`
- The owner's answers to the plan's questions:

| Question | Answer |
|---|---|
| Q1 Focus Time | All focused time counts, and task-less sessions are saved |
| Q2 Streak | Keep yesterday's streak until today ends |
| Q3 Goal | An edit control on the card, stored per user on the device |
| Q4 Calendar | Events + pinned blocks + due tasks |
| Q5 Time zone | Not asked; the plan's recommendation (the device time zone) was used. On the owner's devices that is `Africa/Cairo`. |

## 1. Issues and root causes

| ID | Root cause | Fix |
|---|---|---|
| P1-01 Weekly Rhythm | Buckets were built at local midnight but keyed with `toISOString()` (UTC). Completions were keyed by their UTC date. East of UTC, today's completions fell into no bucket. | `buildRealActivitySeries` now keys every timestamp with `localDayKey()`. "Completed" uses the completion time only. |
| P1-02 Focus Time | A `localStorage` counter keyed by the UTC date, shared by every account on the browser, and never read from `focus_sessions`. | The Focus Time stat is derived from the user's own `focus_sessions` (RLS: own rows). It counts every finalized session's `elapsed_seconds`, by local day, deduplicated by `client_session_key`. |
| P1-03 Day streak | A stored counter that advanced only while the Dashboard was open; not per user; never reverted. | Derived on every render from local days with a personal `completed_at` or a focus session. |
| P1-04 Completed today | Used the shared task row's `updated_at`. | Uses the personal `completed_at`. The database trigger sets it once, keeps it on edits and clears it on reopen. |
| P1-05 Today's goal | Unvalidated `Number(localStorage)`, so `0/0` gave `NaN`. No way to set it. | `normalizeGoal` and `goalProgress` (whole number 1..50, percent 0..100), plus a pencil edit on the card, stored per user. |
| P1-06 Calendar | Listed only open tasks due today. | Merges Important Events (own + readable shared), the user's pinned blocks and open tasks due today. Each task appears once; prep tasks are shown under their event. |

**More on P1-02:**
- Task-less sessions are now saved too, at the same lifecycle moment (`endedUntaskedSession`), with their own session key. A natural completion that happened while the page was closed is dated at the moment the countdown ended.
- The counter remains only as a per-user, local-day fallback for when the records cannot be read.

**More on P1-06:**
- Isolated Spaces are excluded.
- Cancelled events are skipped.
- An event opens the Schedule tab (`/app/tasks?view=schedule`); a task opens its details.

## 2. Files changed

**New:**
- `src/lib/dashboardStats.js`: pure functions.
- `scripts/test-dashboard-stats.test.mjs`: tests.

**Modified:**

| File | Change |
|---|---|
| `src/pages/DashboardPage.jsx` | Metrics, the goal editor and the calendar section only |
| `src/contexts/FocusContext.jsx` | Stats come from the session records; task-less sessions are logged; the fallback key is per user and per local day |
| `src/features/focus/focusTracking.js` | Adds `endedUntaskedSession`. No existing function changed. |
| `src/services/tasks.service.js` | Adds `recordUntaskedFocusSession` and `listMyFocusSessions` |
| `src/services/resources.service.js` | `buildRealActivitySeries` only. It is shared with the Resources page, so that chart gets the same timezone fix. |
| `src/pages/FocusPage.jsx` | Reads the same per-user goal through `normalizeGoal`. Its own numerator (sessions) is unchanged. |

## 3. Database changes

**None.** These existing tables, constraint and policies are used:
- `focus_sessions`: `task_id` is nullable, `client_session_key` is unique, select/insert are limited to the user's own rows.
- `task_assignees.completed_at`
- `important_events` and `important_event_tasks`
- `planning_pinned_blocks`

No migration was written or run.

## 4. Tests added

`scripts/test-dashboard-stats.test.mjs` has 37 tests. The time-zone cases run in child processes with a fixed `TZ`.

| Area | Cases |
|---|---|
| Weekly Rhythm | Original bug reproduced; Cairo and UTC; 00:00 and 23:59; week; month and year; leap year; empty days; duplicates; open tasks |
| Completed today | Renamed old task; own vs co-assignee; reversal; 7-day window; Cairo midnight |
| Focus Time | Completed + stopped; duplicate key; two users; 01:30 Cairo; empty |
| Untasked sessions | Pause vs stop; natural completion; task-linked excluded; reload uses the countdown end time |
| Streak | Consecutive days; morning grace; gap; same-day duplicates; reversal; per user; Cairo boundary |
| Goal | 0, negative, empty, NaN, Infinity, text, cap; percent bounds; per-user key |
| Calendar | Order; overlap; pinned task once; prep under event; multi-day event; duration; cancelled; isolated Space; done tasks; duplicate events; empty day |

**Fail-before / pass-after:**
- The Weekly Rhythm test runs the **old** keying in `TZ=Africa/Cairo`, and it reproduces the bug (today = 0).
- The other old calculations lived inline in `DashboardPage` or `FocusContext` and could not be imported without React, so their "before" behaviour is shown inside the tests, for example the old UTC key `2026-12-14` for a 01:30 Cairo session. They are not run as the old code.

## 5. Test results

| | Before | After |
|---|---|---|
| `npm test` | 149 / 149 pass | **186 / 186 pass**: 37 new; all existing focus, assignee, scheduling and Share Only tests unchanged |

The new file also passes under `TZ=Africa/Cairo`, `UTC`, `America/New_York` and `Asia/Tokyo` (32 tests at the time that was checked).

## 6. Build

`vite build` passes. The bundle-size warning (DASH-17, P2) is unchanged.

## 7. Remaining limitations (honest)

- **Not verified live:**
  - The Dashboard was **not** checked signed in, because the in-app browser has no session.
  - No live database query was run. Inserting task-less rows into `focus_sessions` relies on the existing RLS insert policy, which is untested here.
  - Browser check done: after a clean reload, the login page loads with no new console errors.
- **Focus history:** the Dashboard reads 60 days of sessions, so the streak shows at most 60, plus any task completions still loaded. Completions of tasks that are in the trash or purged no longer count.
- **Old sessions:** task-less sessions from **before** this change exist only in the old local counter and are not in the records, so today's total may look lower on the first day.
- **Spec conflict (not resolved; owner decision needed):** the Focus page shows the same goal number against **sessions**, while the Dashboard counts **tasks**. Only the storage was unified.
- **Time zone:** the "local day" is the device's time zone, not a forced `Africa/Cairo`.
- **Calendar:**
  - The engine's *proposed* (unpinned) plan is not shown, by decision Q4.
  - Events are re-read when the task list changes, not in real time.

## 8. P1 issues not fully resolved

None in code. All six still need a signed-in visual and live-database check before sign-off.

## 9. Scope

No P2 or P3 finding was changed. Still open:
- Viewer Space cards
- The "in sync" hint
- The priority scales
- The null-Space link
- Bundle size
- The checkbox double-submit
- The English toasts and the existing gendered Arabic

The new Arabic strings are gender-neutral and follow the page's existing inline `ar ? … : …` style.
