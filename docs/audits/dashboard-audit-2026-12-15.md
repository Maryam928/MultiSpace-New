# MultiSpace — Dashboard QA & Quality Audit

- **Date:** 2026-12-15
- **Scope:** `/app` Dashboard and the code it depends on.
- **Mode:** audit only. No source, schema, migration or data was changed for this audit.

**Environment:**
- Local dev server on `localhost:5174` (Vite).
- Node test runner.
- Browser automation: the in-app browser pane, which was **not signed in**.

---

## A. Executive summary

**Overall status: NOT READY TO SIGN OFF.**
- The Dashboard builds and its unit tests pass.
- Four of the seven headline metrics have confirmed or near-certain correctness defects:
  - Weekly Rhythm
  - Focus Time
  - Day Streak
  - Today's Goal
- All rendered UI checks (responsive, RTL, themes, interactions) are **BLOCKED**. The browser session was signed out, and the auditor does not enter passwords.

| | Count |
|---|---|
| Checks executed | 14 |
| Passed | 6 |
| Failed (defect confirmed by execution or by exact code trace) | 8 |
| Blocked | ~150 (every rendered or interactive check, and every live-DB check) |
| Issues recorded | 24 (P0: 0 · P1: 6 · P2: 11 · P3: 7) |

**What "executed" means here:**
- Build, unit tests and the i18n verifier were run.
- The auth redirect was observed in the browser.
- A timezone reproduction script was run under `TZ=Africa/Cairo` and under `UTC`.
- Code traces with exact file and line citations were done for every metric.
- Nothing is marked "passed" unless it was run or traced end to end.

**Passed:**
1. `vite build` succeeded.
2. `npm test` passed 149/149. None of these tests cover `DashboardPage`.
3. `verify-i18n` passed (2001 keys present in EN and AR).
4. An unauthenticated visit to `/app` redirects to `/login`.
5. Dashboard data comes from `WorkspaceContext`, which only holds rows that RLS returned, so there is no direct cross-user query on the Dashboard. This is a code trace only; the live RLS run is blocked.
6. Isolated Spaces are excluded from tasks, files and Active Spaces (`DashboardPage.jsx:54-60,231`, `WorkspaceContext.jsx:663-665`).

---

## B. Issues by severity

| ID | Sev | Area | Title |
|---|---|---|---|
| DASH-01 | P1 | Weekly Rhythm | Today's completions are missing from the chart for any user east of UTC (e.g. Egypt, UTC+2). Every bar is shifted by one day. |
| DASH-02 | P1 | Focus Time | Stats are stored only in `localStorage`, keyed by the **UTC** date. They are per browser, not per user, and not read from `focus_sessions`. |
| DASH-03 | P1 | Day Streak | Kept in `localStorage` (`ms-streak`), not per user and not from history. It only advances on the days the Dashboard is opened, and never goes down when a completion is undone. |
| DASH-04 | P1 | Today's Goal / Streak | "Done today" is measured by `tasks.updated_at`, not `completed_at`. It miscounts on any edit of a done task, and misses multi-assignee completions. |
| DASH-05 | P1 | Today's Goal | A goal of `0` or a non-numeric value renders `NaN%` or `100%`. There is no UI to set the goal. |
| DASH-06 | P1 | Calendar | "On your calendar" shows only tasks due today. Important Events and the personal schedule are not shown, despite the section's name. |
| DASH-07 | P2 | Active Spaces / Space cards | Viewer Spaces are counted and shown as cards, but their tasks are filtered out, so they always show "0 open · none due" and 0 % progress. |
| DASH-08 | P2 | Active Spaces | The hint "All spaces in sync" is hard-coded and not backed by any check. |
| DASH-09 | P2 | Tasks Due | Overdue tasks from earlier days are not in the headline number, while tasks due earlier today are counted as both "due" and "overdue". The definition is unspecified. |
| DASH-10 | P2 | Completed | The 7-day window is rolling (today − 6 days), but the label says "This week". The fallback to `updated_at` causes the DASH-04 problem here too. |
| DASH-11 | P2 | Today's priorities | The ordering is the Dashboard's own (priority, then deadline). It ignores the Smart Planner's personal schedule and event dependencies, so it can contradict the Schedule page. |
| DASH-12 | P2 | Priority labels | The scale is defined twice with different words. TaskModal has "P3 = Low, P4 = Low"; constants has "3 = Medium". The Dashboard shows no priority at all. |
| DASH-13 | P2 | Space cards | Only the first 4 Spaces are shown, in load order. There is no "more" count, and the progress bar has a 4 % minimum, so empty Spaces look started. |
| DASH-14 | P2 | Recent files | A file with `workspace_id = null` passes the filter and links to `/app/w/null/files`. |
| DASH-15 | P2 | Multi-tab | Focus stats are written per tab, with no `storage`/`BroadcastChannel` sync. Two tabs disagree, and a finishing timer in two tabs can double-count. Not executed; this is a risk. |
| DASH-16 | P2 | Quick launch | `getAllAppsForUser` errors are silently ignored. A failure looks like "No apps added yet". |
| DASH-17 | P2 | Performance | A single JS chunk of **2.23 MB** (625 kB gzip); Vite warns about it. The Dashboard is not code-split. |
| DASH-18 | P3 | i18n | Toasts are hard-coded in English: "Task completed/reopened", "“x” was updated/added", the delete descriptions. |
| DASH-19 | P3 | i18n (gender) | Gendered Arabic breaks the project rule: the hero button "ابدأ التركيز", and focus toasts "أحسنت" and "جاهز". |
| DASH-20 | P3 | Hero | The "01 / THE FOCUS ORBIT" caption is decorative text read by screen readers. The greeting uses device-local hours, which is fine, but untested. |
| DASH-21 | P3 | Weekly Rhythm | Bars have a 12 % minimum height, so zero days look like activity. The tooltip label comes from `document.documentElement.lang` at compute time and goes stale after a language switch until data changes. |
| DASH-22 | P3 | Sidebar (collapsed) | The Spaces list and "create space" are unreachable in collapsed mode (`tabIndex=-1`, `pointer-events-none`). Labels are native `title` only. |
| DASH-23 | P3 | Tests | No unit test covers any Dashboard metric. All 149 tests are for other modules, which is why DASH-01 to DASH-05 went unnoticed. |
| DASH-24 | P3 | Shared Spaces | Unassigned tasks created by *another* member are hidden from the owner's Dashboard (`isTaskAssignee` → `task.user_id`). This may be intended (personal view). Spec unresolved. |

No P0 was **confirmed**. The P0-class checks (cross-user leakage through Dashboard queries) are BLOCKED, so the absence of a P0 is not evidence of safety.

---

## C. Detailed findings

### DASH-01 — Weekly Rhythm drops today's completions (P1, confirmed by execution)

**Where:**
- `src/services/resources.service.js:93-124`
- Used at `src/pages/DashboardPage.jsx:239-242,272-275`

**Problem:**
- Buckets are built at **local** midnight and then keyed with `toISOString().slice(0,10)`, which is the **UTC** date (line 98).
- Completions are keyed by the UTC date of `completed_at` (line 122).
- For UTC+2, today's local-midnight bucket gets the key of *yesterday's* UTC date.

**Reproduction:** run `TZ=Africa/Cairo node tzcheck.mjs`. The script reproduces the bucket logic with "now" = 2026-12-15 10:00 local and one task completed at 09:30 local.

| | `TZ=Africa/Cairo` | `TZ=UTC` |
|---|---|---|
| Today's bucket key | `2026-12-14` | `2026-12-15` |
| Completion key | `2026-12-15` | `2026-12-15` |
| Counted in the chart? | **No** | **Yes** |

**Expected:** a task completed today appears in today's bar, and the bar total equals the headline number.

**Actual:**
- In Egypt, today's bar shows yesterday's completions (shifted to UTC).
- Completions after 02:00 local today are dropped.
- The bar total does not equal `completedThisWeek` (line 260).

**Recommendation:** build every key with a local-date helper, `YYYY-MM-DD` from `getFullYear/getMonth/getDate`. Do this for both buckets and events, and also for the `created` and `filesUploaded` series.

### DASH-02 — Focus Time is device-local and UTC-dated (P1, confirmed by code trace and by the same date reproduction)

**Where:** `src/contexts/FocusContext.jsx:36-60,122-130`

**Problem:**
- Stats live in `localStorage['ms-focus-stats']`, keyed by `new Date().toISOString().slice(0,10)`.

**Consequences:**
- **(a) Wrong day boundary:** a session at 01:30 Cairo time is stored under the previous day (reproduced: `2026-12-14`), and "today" resets at 02:00 local.
- **(b) Not tied to the account or to `focus_sessions`:**
  - Signing in on another device shows 0.
  - Clearing storage loses the history.
  - A second account on the same browser sees the first account's minutes, because the key is not user-scoped.
- **(c) Only finished phases count:** sessions stopped or interrupted are excluded, since `completedSession` is non-null only in `focusTracking.js:328`. Whether that is intended is unspecified.

**Expected:** today's total equals the sum of the user's `focus_sessions` for the local day.

**Recommendation:** derive the stat from `focus_sessions`, using the local day and the user id.

### DASH-03 — Day Streak definition is fragile (P1)

**Where:** `DashboardPage.jsx:80-108`

**Problems:**
- The key is `ms-streak` and is not per user.
- It is incremented inside a `useEffect` that runs **only while the Dashboard is mounted**. A user who works every day but opens the Dashboard every other day gets their streak reset to 1.
- "Active" means `focusStats.sessions > 0`, which inherits DASH-02, or a done task with `updated_at` today, which inherits DASH-04.
- Undoing a completion never decrements the streak.
- Two tabs can race the read-modify-write.
- First-time users get 0 until the first activity, which is correct.

**Status:** the specification is unresolved. There is no written definition of what counts as a streak day.

### DASH-04 — "Done today" uses `updated_at` (P1)

**Where:**
- `DashboardPage.jsx:92-95,234-237`
- Compare `completedThisWeek` at line 261, which uses `completed_at || updated_at`.

**Failure cases:**
- Editing the title of a task completed last week marks it "done today" and inflates Today's Goal and the streak.
- For multi-assignee tasks, `personalTaskView` replaces `status` and `completed_at` with the user's assignment (`taskAssignees.js:126-135`), but `updated_at` stays the shared task's. A personal completion today is therefore not counted if nobody touched the task row.

**Recommendation:** use the personal `completed_at` everywhere.

### DASH-05 — Today's Goal division (P1)

**Where:** `DashboardPage.jsx:86-88,309`

**Problem:** the goal is `Number(localStorage['ms-daily-goal'] || 3)`, with no bound or validation.

| Stored value | Goal | Shown | Why |
|---|---|---|---|
| `"0"` | 0 | `NaN%` or `100%` | `0/0` → `NaN` → `Math.min(100, NaN)` = `NaN%`; any completion gives `100%` |
| `"abc"` | `NaN` | `NaN%` | `Number("abc")` |

No screen in the app writes this key; only `FocusPage.jsx:134` reads it. So the goal is effectively a fixed 3, and users cannot change it.

**Status:** specification unresolved. Is a configurable goal intended?

### DASH-06 — "On your calendar" is not a calendar (P1, specification gap)

**Where:** `DashboardPage.jsx:266-269,407-432`

**Problem:**
- It lists only `dueToday` open tasks, at most 4.
- Important Events (`features/scheduler/ImportantEventsPlanner.jsx`, `usePlanningData.js`) and planned blocks are never read.
- Event-linked tasks are shown as plain deadlines.
- An overdue task due earlier today is still listed, with no overdue marker.

### DASH-07 — Viewer Spaces always look empty (P2, code trace)

**Where:** `DashboardPage.jsx:72-77` versus `:231,326-330`

**Problem:**
- `dashboardTasks` drops tasks from Spaces where the role is not owner or editor, or where `is_readonly` is set.
- `activeWorkspaces` still includes viewer Spaces, and the cards compute counts from the filtered list.
- A viewer Space with 10 open tasks shows "0 open · none due" and a 4 % bar.

### DASH-09 — Tasks Due definition (P2, specification unresolved)

**Where:** `DashboardPage.jsx:251-252,304`

| Metric | Rule |
|---|---|
| Headline | Open tasks whose deadline is on the local calendar day |
| `overdue` | Open tasks with deadline < now |

**Consequences:**
- A task due today at 09:00 is counted, at 15:00, in both "due" and "overdue".
- A task overdue since yesterday is in neither the headline nor "due".

**Other observations:**
- Tasks with no deadline are excluded, which looks correct.
- Done and cancelled tasks are excluded, since only `todo` and `in_progress` count.

### DASH-10 — "Completed · This week" (P2)

**Where:** `DashboardPage.jsx:257-263`

**Problem:** the window is a rolling 7 days, today − 6 days to now, but it is labelled "This week" while the chart says "Last 7 days". There is no week-start rule (Saturday, Sunday or Monday) for Egypt.

### DASH-11 — Priorities ignore the planner (P2)

**Where:** `DashboardPage.jsx:255`

**Problem:**
- The list is sorted by priority, then deadline.
- It does not use `planningTasks` or the scheduling engine.
- Tasks blocked by an Important Event dependency or a pinned block can appear at the top.
- No priority or "blocked" label is shown.
- The checkbox is disabled for non-assignees and for viewers, which is correct.

### DASH-12 — Two different priority scales (P2)

**Where:** `features/tasks/components/TaskModal.jsx:31-37` versus `lib/constants.js:23-29`

| Value | TaskModal | constants |
|---|---|---|
| 1 | High | Critical |
| 2 | Medium | High |
| 3 | Low | Medium |
| 4 | Low | Low |
| 5 | Minimal | Minimal |

### DASH-14 — Broken link for unscoped files (P2)

**Where:** `DashboardPage.jsx:57-58,448`

**Problem:** files with no `workspace_id` are kept, and their link becomes `/app/w/null/files`.

### DASH-15 — Multi-tab focus stats (P2, risk, not executed)

**Problem:** there are no `storage` or `BroadcastChannel` listeners in `src`. Each tab keeps its own `stats` state and writes the whole object back, so the last writer wins.

### DASH-17 — Bundle size (P2, measured)

`dist/assets/index-*.js` is 2,232.93 kB (624.82 kB gzip), with a Vite warning. Only the MIA and Chat pages are split.

### DASH-18 / DASH-19 — i18n (P3)

**Hard-coded English:**
- `DashboardPage.jsx:148,179,196,211-212`

**Gendered Arabic:**
- `DashboardPage.jsx:293` ("ابدأ التركيز")
- `FocusContext.jsx:312-318` ("أحسنت", "جاهز")

---

## D. Statistics verification

| Metric | Source | Calculation | Test result | Status |
|---|---|---|---|---|
| Tasks due | `WorkspaceContext.globalTasks` → personal view, owner and editor only (`:72-77`) | Open tasks due on the local day (`:252`); hint shows open and overdue | Code trace; the definition overlaps overdue | **FAIL / spec unresolved** (DASH-09) |
| Focus time | `localStorage ms-focus-stats` (`FocusContext.jsx:36-60`) | Sum of finished focus phases, keyed by UTC date | Date key reproduced as wrong in UTC+2 | **FAIL** (DASH-02) |
| Active spaces | `workspaces` minus suspended minus isolated (`:231`) | Count | Code trace; includes viewer Spaces; hint is static | **FAIL (P2)** (DASH-07, DASH-08) |
| Completed | Done personal tasks (`:250,257-263`) | `completed_at \|\| updated_at` ≥ today − 6 days | Code trace | **FAIL (P2)** (DASH-04, DASH-10) |
| Day streak | `localStorage ms-streak` (`:80-108`) | Increments when active and the Dashboard is mounted | Code trace | **FAIL** (DASH-03) |
| Today's goal | `doneTodayCount` / `ms-daily-goal` (`:86-88,234-237,309`) | `updated_at` today / goal | Code trace; the 0-goal path gives `NaN` | **FAIL** (DASH-04, DASH-05) |
| Weekly rhythm | `buildRealActivitySeries` (`resources.service.js:87-135`) | Completions per UTC day key | Executed reproduction: today missing in Cairo | **FAIL** (DASH-01) |

No metric is marked correct. None could be checked against real rows, because the live DB is blocked.

---

## E. Interaction verification

| Element | Expected | Actual (code trace) | Status |
|---|---|---|---|
| Start focus | Opens the focus timer | `Link /app/focus` with no task preselected | Traced; rendered check BLOCKED |
| Add task (hero) | Opens the task modal; creates the task in a writable Space | `TaskModal`; falls back to the first writable Space; error toast shown | Traced; BLOCKED |
| Space card | Opens the Space | `Link /app/w/:id` | Traced; BLOCKED |
| All spaces / View all tasks / View schedule | Navigate | `/app/spaces`, `/app/tasks`, `/app/tasks` | Traced. "View schedule" goes to Tasks, not the Schedule page (P3 observation) |
| Task checkbox | Toggles personal completion | `updateMyTaskAssignment` or `updateTask`, then refresh and toast. No in-flight guard, so a double click can toggle twice | **Risk**; BLOCKED |
| Task title / calendar entry | Opens details | `TaskDetailsModal` | Traced; BLOCKED |
| Ask MIA | Opens MIA for all Spaces | `/app/mia?space=all`, shown only when an active Space exists | Traced; BLOCKED |
| Recent file | Opens the Space's files | See DASH-14 | FAIL for null Space |
| Quick launch app | Opens the mini window | `InAppMiniWindow` | BLOCKED |
| Weekly rhythm bars | — | Static, with a `title` tooltip only | Not interactive |
| Quick add, Search, Language, Theme, Notifications, Profile, Sidebar toggle, Spaces dropdown, Add space | — | Live in AppShell and Sidebar, not the Dashboard | BLOCKED (rendered) |

---

## F. Responsive verification

1920×1080, 1440×900, 1366×768, 1280×720, 1024×768, 768×1024, 430×932, 390×844, 360×800: **all BLOCKED**, because the Dashboard requires sign-in.

Code observations only (not passes):
- Stats grid: 2 columns, then 3 at `md`, then 6 at `2xl`.
- The main grid gets a 356 px side column only at `xl`.
- The hero orbit image is a fixed 530 px wide at `sm` and above.
- At 360 px the hero title is 36 px. Overflow is likely but unverified.

---

## G. Localization and theme verification

| Area | Result |
|---|---|
| English LTR | BLOCKED (rendered). Code: hard-coded English toasts (DASH-18). |
| Arabic RTL | BLOCKED (rendered). Code: directional icons use `rtl:` flips; the chart is forced `dir="ltr"` (intended). Gendered strings (DASH-19). |
| Dates and numbers | Arabic dates use `Intl` with `'ar'`, so the digits are Arabic-Indic in the hero but Latin in chart tooltips (`ar-u-nu-latn`). Inconsistent; unverified visually. |
| Light mode | BLOCKED |
| Dark mode | BLOCKED. A global dark-hover safety net was added in a previous session; it is not verified on the Dashboard. |

---

## H. Security findings

- **No client-side-only authorization was found** on the Dashboard read path: data comes from RLS-filtered context queries.
- **Write paths re-check permissions in the UI** (`canManageTask`), and the database enforces roles and suspension per the existing migrations and SQL tests.
- **Live verification is BLOCKED:**
  - `npm run verify:rls` needs two test accounts' credentials.
  - The 37 SQL tests in `supabase/tests` need a database run by the owner.
- **Privacy risk (P2):** `ms-streak`, `ms-focus-stats` and `ms-daily-goal` are not user-scoped. On a shared computer, the next account sees the previous user's focus minutes and streak.
- **Error messages:** raw Supabase messages are shown in some toasts, such as the file upload "Database record failed: …". They are not credentials, but they expose schema names. P3.
- **Not tested:** removal of membership updating the Dashboard in place. `refreshWorkspaces` runs only on user actions here; there is no realtime subscription on this page.

---

## I. Untested areas (BLOCKED, never marked passed)

1. Every rendered and interactive check, which needs a signed-in session:
   - Phases 6, 7, 9, 10 and 11
   - Focus timer flows in Phase 8
2. Live DB checks:
   - RLS
   - Shared, viewer and Share Only visibility
   - Membership removal
   - Real metric values versus the rows
3. Performance on empty, small and large datasets; slow network; memory and listener leaks.
4. Lint: the ESLint config at `D:\eslint.config.js` (outside the project) fails on a missing `neostandard`. No type-check is configured, since the project is plain JS.

---

## J. Prioritized action plan (no fixes applied)

1. **Security and integrity:**
   - Run `verify:rls` and the SQL tests on DEV with test accounts.
   - Scope or move the `localStorage` stats to the user and the database (DASH-02, DASH-03).
2. **Business logic:**
   - DASH-01: local date keys.
   - DASH-04: personal `completed_at`.
   - DASH-05: goal validation and a setting.
   - DASH-09 and DASH-10: write the metric definitions first.
   - DASH-07: viewer cards.
   - DASH-11 and DASH-06: align with the planner and events.
3. **Broken functionality:**
   - DASH-14: null-Space link.
   - DASH-16: quick launch error state.
   - Checkbox double-submit guard.
4. **Responsive and accessibility:**
   - Sign in and run the 9 viewports, EN/AR, light/dark.
   - DASH-22: collapsed sidebar.
   - DASH-20: decorative text.
5. **Visual:**
   - DASH-13: the 4 % bar minimum and the 4-Space cap.
   - DASH-21: the 12 % bar minimum.
   - DASH-12: one priority scale.
6. **Performance:**
   - DASH-17: route-level code splitting.
   - DASH-23: add Dashboard metric unit tests, including timezone cases with `TZ=Africa/Cairo`.

**Evidence:**
- Reproduction script: `C:\Users\DELL\AppData\Local\Temp\claude\s\053946806567\scratchpad\tzcheck.mjs`.
- Commands run: `npx vite build`, `npm test`, `node scripts/verify-i18n.mjs`, and the reproduction script under `TZ=Africa/Cairo` and `TZ=UTC`.
