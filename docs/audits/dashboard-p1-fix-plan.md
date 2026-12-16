# Dashboard P1 fix plan

This plan covers the six P1 findings from `dashboard-audit-2026-12-15.md`, dated 2026-12-15. It is awaiting approval, and no code has been changed yet.

## Shared foundation (removes most of the dependencies between the issues)

Issues 01, 02, 03 and 04 all depend on one question: which local day does a timestamp belong to?

**Plan:**
- Create a new pure module, `src/lib/dashboardStats.js`, with no React and no Supabase. It will hold:
  - `localDayKey(date)`: builds `YYYY-MM-DD` from `getFullYear`, `getMonth` and `getDate`, never from `toISOString`.
  - `startOfLocalDay(date)`
  - `isSameLocalDay(a, b)`
  - The pure metric functions listed below.
- "Local" means the browser's time zone. On the user's devices that is `Africa/Cairo`.
- The tests run the same functions under `TZ=Africa/Cairo` and `TZ=UTC`, using a fixed "now".
- I recommend not hard-coding Cairo. A user travelling, or a member in another country, should see their own day. See Q5.

---

## P1-01 Weekly Rhythm: timezone offset

**Root cause:**
- `resources.service.js:93-124` builds buckets at local midnight but keys them with `toISOString()`, which is a UTC date.
- Completions are keyed by their UTC date.
- In UTC+2, today's completions fall into a bucket that does not exist, so they are dropped. Every other bar is shifted by one day. This was reproduced with `tzcheck.mjs`.

**Fix:**
- Use `localDayKey` for the buckets and for every tally: created, completed and files.
- The completion time is the personal `completed_at` (see P1-04). There is no fallback to `updated_at` for the "completed" tally.

**Note:** the Resources page uses the same function, so its chart gets the same correction. This is the same bug, not a new feature.

**Files:**
- `src/services/resources.service.js`, in `buildRealActivitySeries` only.
- `src/lib/dashboardStats.js`.

**Tests** (`scripts/test-dashboard-stats.test.mjs`):
- Cairo and UTC
- 00:00, 23:59 and 01:30 local
- A week crossing a Saturday/Sunday
- 1 Jan crossing 31 Dec
- 1 Mar crossing 28/29 Feb
- Empty days give 0
- The sum of the bars equals the 7-day completed count

The first test reproduces the current bug: with the old keying, Cairo today is 0.

## P1-02 Focus Time

**Root cause:**
- `FocusContext.jsx:36-60,122-130` keeps a `localStorage` counter keyed by the UTC date. It is not tied to the user and not read from the database.
- The real history table `focus_sessions` already exists. It has:
  - per-user RLS
  - a `client_session_key unique` column, which deduplicates refreshes and repeated finalize calls
  - `elapsed_seconds`, `ended_reason` and `ended_at`

**Data limitation (important):**
- A focus session is written to `focus_sessions` **only when a task is linked**. `buildFinalizedFocusPayload` returns `null` without `activeTaskId` (`focusTracking.js:139-140`).
- Sessions with no task exist only in the local counter today.

**Fix (no migration needed):**
- **Source:** Focus Time is computed from the signed-in user's own `focus_sessions`, for today's local day (by `ended_at`). It sums `elapsed_seconds`.
- **Untasked sessions:** they are also logged as `focus_sessions` rows with `task_id = null`, using the **same finalize moment and the same session key**, so there is no new lifecycle. The table and RLS already allow `task_id = null`. This is a small change in `FocusContext` and `tasks.service`. See Q1.
- **Multiple tabs:** two tabs finishing the same session share one `client_session_key`, so the unique constraint keeps a single row.
- **Fallback:** the old local counter stays only as an offline fallback. Its key becomes user-scoped (`ms-focus-stats:<userId>`) and local-day based. A second account on the same browser then sees nothing from the first.

**Files:**
- `src/contexts/FocusContext.jsx`
- `src/services/tasks.service.js`: one new read function, plus the untasked insert.
- `src/lib/dashboardStats.js`

**Tests:**
- Sum by local day in Cairo and UTC, including a session ending at 01:30 local.
- The same `client_session_key` twice counts once.
- Two users' sessions in the input give only the requested user's total.
- An empty list gives 0.

## P1-03 Day Streak

**Current definition:** in `DashboardPage.jsx:96`, a day counts if the user finished at least one focus session, or completed at least one task.

**Root cause:**
- The streak is a `localStorage` counter (`ms-streak`) that only moves while the Dashboard is open.
- It is not per user.
- It is never recomputed after an undo.

**Fix:**
- Recompute the streak on every render from records:
  - the set of local days with a personal `completed_at`
  - the local days with a `focus_sessions` row
- The streak counts consecutive days ending today. If today has no activity yet, it ends yesterday, so the streak is not broken in the morning. See Q2.
- Duplicate events on one day count as one day.
- An undo clears `completed_at`, so the day disappears automatically.
- `ms-streak` is no longer read.

**History limit:** the Dashboard only has live tasks loaded, plus focus sessions. Tasks in the trash or purged do not count, and focus sessions are read for the last 60 days, so the streak shows at most 60.

**Tests:**
- Consecutive days
- A gap
- Today not yet active
- Duplicate events on one day
- An undo (a task with `completed_at = null`)
- The midnight boundary in Cairo
- Two users

## P1-04 Completed today

**Root cause:** `DashboardPage.jsx:92-95,234-237` uses the task row's `updated_at`.

**What the database already guarantees:**
- Every task has `task_assignees` rows; this is backfilled.
- Each assignee's `completed_at` is set **once**, when that person marks it done.
- It is kept on later edits (trigger `20261219120000_task_assignees.sql:293-296`).
- It is cleared on reopen.
- `personalTaskView` already exposes it as `completed_at`.

So **no migration is needed**.

**Fix:** count personal views with `status = 'done'` and a `completed_at` on today's local day. Use the same field for the 7-day count, with no `updated_at` fallback.

**Tests:**
- A renamed old task (with `updated_at` today) is not counted.
- An assignee done today is counted.
- A co-assignee done today is not counted for me.
- A reopened task is not counted.
- Cairo midnight.

## P1-05 Today's goal

**Root cause:**
- The goal is read from `localStorage['ms-daily-goal']`, defaulting to 3.
- No screen ever writes it.
- `0/0` produces `NaN`.

**Fix:**
- A pure function `goalProgress(done, goal)`. An invalid, zero or negative goal falls back to 3; the goal is capped at 50; the percentage is always a whole number from 0 to 100.
- The Focus page reads the same goal through the same function.

**Goal setting:** see Q3.

## P1-06 "On your calendar"

**Root cause:**
- It lists only open tasks due today.
- Important Events are never loaded.
- The section ignores the personal schedule.

**Existing data the Dashboard can read without running the engine:**
- `important_events`, through `listImportantEvents()`. RLS controls what shared events a member sees. Isolated Spaces are excluded on the client, as for tasks.
- `planning_pinned_blocks` for the user (`listPinnedBlocks(userId)`). These are the times the user fixed themself.
- Event preparation links (`listEventPrepLinks`), so a prep task is shown under its event, not as a second entry.
- Today's due tasks from the personal view, as now.

**Fix:**
- Merge these into one list for today, sorted by start time.
- An event shows its time range. Overlapping items are both shown.
- A task appears only once. If it has a pinned block today, it shows at that time; otherwise it shows at its deadline.
- Clicking an event opens the Schedule page. Clicking a task opens its details, as now.

**Not included:** the engine's *proposed* (unpinned) blocks. Showing them would mean running `buildPlan` on the Dashboard, which is effectively a second scheduler. See Q4.

**Files:**
- `src/pages/DashboardPage.jsx`, calendar section only, with the same visual style.
- `src/lib/dashboardStats.js`, for the merge.

**Tests:**
- Merge order
- Overlap
- No duplicate when a task is pinned and due today
- Prep task under its event
- An event from an isolated Space is excluded
- An empty day

---

## Database changes

**None required.** The plan uses only existing tables and policies:
- `focus_sessions`
- `task_assignees.completed_at`
- `important_events`
- `planning_pinned_blocks`

## Out of scope (left untouched)

All P2 and P3 findings, for example:
- viewer Space cards
- the "in sync" hint
- the priority scales
- the null-Space link
- bundle size
- English toasts and gendered Arabic

## Questions that need an answer before implementation

**Q1 — Focus Time:**
- Option A: should it count **all** focused time (completed + stopped + skipped sessions, by `elapsed_seconds`)?
- Option B: should it count only **naturally completed** sessions, as the current local counter does?
- Also: may sessions with no linked task be saved to `focus_sessions`? This is required for them to count at all.

**Q2 — Streak:**
- Keep the current rule: a focus session **or** a completed task.
- If today has no activity yet, keep showing yesterday's streak, instead of 0, until midnight.

**Q3 — Goal:**
- (a) Keep a fixed 3 and only make it safe.
- (b) Add a small edit control on the goal card, stored per user on this device. No migration.
- (c) Store it in the database per user. This needs a migration, which I would prepare and not run.

**Q4 — Calendar:** are events + pinned blocks + due tasks enough, or must the engine's proposed plan also appear?

**Q5 — Time zone:** use the device's time zone (Cairo for you), or always force `Africa/Cairo`?
