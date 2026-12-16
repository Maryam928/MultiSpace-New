# Dashboard P1 follow-up review

- **Date:** 2026-12-15
- **Mode:** review only. No code, schema or data was changed for this review.
- **Live verification:** BLOCKED. The in-app browser is still on `/login`, and the auditor does not enter passwords. Nothing below that involves the database was run live; it comes from the migration files and the code.

---

## 1. Day streak: the 60-day limit

### Current behaviour

The streak (`DashboardPage.jsx`, `computeStreak(activityDayKeys(...))`) reads two sources.

| Source | What it holds | Where |
|---|---|---|
| Focus sessions | Only the last 60 local days | `FocusContext.jsx`, `HISTORY_DAYS = 60`, `listMyFocusSessions(uid, since)` |
| Task completions | Only tasks still loaded on the client | — |

**The task source is shorter than 60 days.**
- `20261227120000_auto_trash_completed_tasks.sql` moves every completed task to the owner's Trash **30 days after `completed_at`**.
- From then on it is no longer in the task list.

### Confirmed incorrect results (code trace)

- **(a) More than 60 consecutive days:** the streak is capped at 60, because older focus days are never loaded and the loop stops at the first missing day.
- **(b) Task-only days (no focus session) older than 30 days:** those days vanish as soon as the tasks are auto-trashed. A long streak built from tasks drops to about 30 days, or breaks at day 31.
- **(c) Purged tasks:** if a task is deleted permanently, its completion day disappears. Its `task_assignees` row cascades away.

### Proposed approach

Compute the streak in the database, read-only, for the caller only.

**New SQL function:** `public.get_my_activity_streak(p_time_zone text) returns int`
- `security invoker`, granted to `authenticated` only.
- `p_time_zone` is validated against `pg_timezone_names`; otherwise it falls back to `'Africa/Cairo'`.
- **Days** = distinct local dates, from:
  - `task_assignees.completed_at` where `user_id = auth.uid()`
  - `focus_sessions.ended_at` where `user_id = auth.uid()` and `elapsed_seconds > 0`
- **Count:** "gaps and islands": consecutive dates ending at today, or at yesterday if today has no activity yet (the rule already approved).
- **Cost:** it reads only date values, never the rows themselves, and stops at the first gap. Long histories cost one index range scan.

**New index:** `focus_sessions (user_id, ended_at desc)`. The existing index starts with `task_id`, so it does not help here.

**Client:**
- The Dashboard calls the function once on load and after a completion or a focus session.
- Until it answers, or if the migration has not been applied, the current 60-day client calculation stays as the fallback, labelled as such in code.

**Open question (needs your decision):** should a task completed and **later moved to Trash** still count toward past streak days?
- I recommend **yes**: the work happened.
- If the row is purged permanently, it is gone either way.

A migration is required. It would be written as a separate file and **not run**.

---

## 2. Daily goals: two separate preferences

### Existing storage

| Store | Scope | Notes |
|---|---|---|
| `localStorage['ms-daily-goal:<userId>']` | Per user, per device | Written by the Dashboard pencil; also read by the Focus page |
| `localStorage['ms-daily-goal']` | Device, legacy | Read as a fallback only |
| `public.profiles` | Account, synced | Columns `preferred_language` and `preferred_theme`. RLS: `profiles_select_own` and `profiles_update_own`, so only the user can read or write. Accessed through `profile.service.js`. |

`profiles` is the existing account-level preference store, and its read policy is own-row only, so goals stored there are not visible to Space members.

### Proposal

**Migration** (separate file, not run):

```sql
alter table public.profiles
  add column if not exists daily_tasks_goal smallint not null default 3
    check (daily_tasks_goal between 1 and 50),
  add column if not exists daily_focus_goal smallint not null default 4
    check (daily_focus_goal between 1 and 20);
```

The default focus goal of 4 equals about 100 minutes of Pomodoro; this is a proposal. See the question below.

**Client:**
- `profile.service.js` reads and updates both columns, in the same way it handles language and theme.
- The Dashboard "Today's goal" card uses `daily_tasks_goal`, with the existing pencil editor.
- The Focus page uses `daily_focus_goal`, with its own small editor in the same style.
- The two are never mixed.

**Migration of existing values:**
- The current device value, if present, is written once to `daily_tasks_goal` on first load after the migration.
- The Focus page has never had its own value, so the focus goal starts at its default.
- Nothing is invented.

**Before the migration is applied:** each goal falls back to its own per-user `localStorage` key, so the meanings are already separated:
- `ms-daily-goal:<uid>` for tasks
- `ms-focus-goal:<uid>` for focus

**Questions:**
- What default should the focus goal have?
- Should it count **sessions** (current Focus page wording) or **minutes**?

---

## 3. Focus Time: verification

Legend: **V** = verified by an executed test; **C** = verified by reading the code or migration; **A** = assumption, not checked against a live database.

| Requirement | Status | Evidence |
|---|---|---|
| Sessions **without** a task are persisted | C + V (logic) | `endedUntaskedSession` is tested for stop, complete, pause, reload. `recordUntaskedFocusSession` upserts into `focus_sessions` with `task_id = null`. The DB accepting the row is **A**: the RLS insert policy `focus_sessions_insert_own` allows it, and `task_id` is nullable, but it was not run live. |
| Sessions **with** a task are persisted | C | The existing RPC `record_task_focus_session` (`20261219120000_task_assignees.sql:641+`) inserts the row, including for non-assignees. Unchanged. |
| Refresh does not duplicate | C + V (logic) | Both paths use the session's `client_session_key`, the column is `unique`, and both the RPC and the upsert use `on conflict do nothing`. The client also dedupes rows by key (tested). |
| Multiple tabs do not double-count | C (partly) | Two tabs finishing the same session send the same key, so one row is kept. **But** the tabs do not sync timer state, so each can show a different running clock until reload. Only the stored *total* is safe. |
| Different accounts never share totals | **FAIL (confirmed by code trace)** | See **BUG-F1** below. Totals are read by `user_id`, and the fallback counter is now per user, but an in-progress timer is shared. |
| Interruption and completion | C + V | Stop, Reset, Skip and preset change log the elapsed time as `stopped`; a natural end logs the full planned time as `completed`; pause logs nothing (tested). |
| Historical sessions not fabricated | C | No backfill was written. Old task-less sessions that only lived in the device counter are **not** migrated, so today may look lower on the first day after release. |

### BUG-F1 (P1, new, confirmed by code trace): a running timer can be logged to the next account

**Problem:** the timer state is stored in `localStorage['ms-focus-session']`, which is not tied to a user (`FocusContext.jsx`, `SESSION_KEY`). `signOut()` does not clear it (`auth.service.js:41-42`).

**Scenario:**
1. User A starts a focus session with no task and signs out.
2. User B signs in on the same browser.
3. The restored timer continues. When B stops it, or when it finishes, `logUntaskedSession` writes the row with **B's** `user_id`.

This existed before for the *device counter*. The P1-02 change now makes it a database record.

For a task-linked session the task is not in B's list, so it is unlinked and not recorded. That part is safe.

**Fix proposal:**
- Store `ownerUserId` in the timer state.
- On restore, or when the user changes, drop or ignore state whose owner differs. Do not log it.
- Clear the key on sign-out.

**Regression test:** a state owned by `u1` restored under `u2` produces no row.

### BUG-F2 (P3, confirmed by code trace): fallback counter counts something different

When the session records cannot be read, the fallback counter counts **completed phases only**. The records count all focused time. Rare (it only happens on a read error), but the two can disagree.

### Observation (not a bug)

Sessions finished in another tab only appear on the Dashboard after a reload or after this tab finishes a session. There is no cross-tab refresh.

---

## 4. Live Dashboard verification

**BLOCKED.** It needs an authenticated session in the in-app browser.

When signed in, the plan is as follows. It is read-only; nothing is created, edited or deleted.

1. Open `/app` and record each of the 7 values and the calendar list.
2. Cross-check them in the browser console against the same data the page loaded:
   - the RLS-filtered `tasks` / `task_assignees` in `WorkspaceContext`
   - `focus_sessions` for the user
   - `important_events` and `planning_pinned_blocks`
3. Recompute each value with the tested functions in `src/lib/dashboardStats.js` and compare.
4. Confirm `Intl.DateTimeFormat().resolvedOptions().timeZone === 'Africa/Cairo'`, and check one completion near midnight if one exists.
5. Shared Spaces: confirm that tasks from viewer Spaces are not counted, that isolated Spaces are absent, and that a shared event appears only if its Space is readable.

No test data will be written without your approval.

---

## 5. Summary

### Remaining confirmed bugs

| ID | Sev | Summary |
|---|---|---|
| BUG-F1 | P1 | A focus timer started by one account is logged to the next account on the same browser. |
| STREAK-1 | P1 (part of P1-03) | The streak is capped at 60 days, and task-only days older than about 30 days are lost (auto-trash). |
| GOAL-1 | P2 (spec) | One stored goal is used for two meanings (tasks on the Dashboard, sessions on the Focus page). |
| BUG-F2 | P3 | The fallback counter counts something different from the records. |

### Proposed changes (not implemented)

1. **BUG-F1:** owner-scoped timer state, cleared on sign-out. Client only, no migration.
2. **Streak:** `get_my_activity_streak(p_time_zone)` function + `focus_sessions (user_id, ended_at)` index; the client keeps a fallback.
3. **Goals:** `profiles.daily_tasks_goal` + `profiles.daily_focus_goal`, with two editors and a one-time copy of the device value.

### Required migrations (prepare only, never run by me)

- `…_activity_streak.sql`: the function, the grant to `authenticated`, and the index.
- `…_profile_daily_goals.sql`: two `smallint` columns with checks and defaults.

### Regression tests needed

| Change | Tests |
|---|---|
| BUG-F1 | State from another user is not logged and not resumed; sign-out clears it. |
| Streak | A SQL test file in `supabase/tests`, which you run: more than 60 days; a gap; today inactive; Cairo vs UTC days; trashed tasks still counted (if approved); another user's rows ignored. Client fallback unchanged. |
| Goals | Independent values; old device value copied once; invalid values rejected by the check; the Focus page reads only the focus goal. |

### Still requiring live verification

- All seven Dashboard statistics and the calendar against real data.
- That a task-less `focus_sessions` insert is accepted by RLS on DEV.
- Shared Space visibility on the Dashboard.
