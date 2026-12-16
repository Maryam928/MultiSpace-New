# Migration review: `20261231180000_focus_session_owner_guard.sql` (Phase 1, read-only)

- **Date:** 2026-12-15
- **Status:** NOT APPLIED.
- **How this review was done:** against the migration files in the repository. No database was queried. The live DEV schema and its existing rows must be confirmed with the read-only checks in section 6.

## 1. Exact SQL behaviour

### Table `public.focus_session_checkpoints` (new, empty)

**Columns:**
- `client_session_key` (PK, 1–200 chars)
- `user_id` (FK `auth.users`, cascade)
- `task_id` (FK `tasks`, cascade)
- `flushed_seconds` (≥ 0)
- `updated_at`

**Security:**
- RLS is on. Select, insert and update are allowed **only where `auth.uid() = user_id`**.
- There is no delete policy.
- Table grants are revoked and then re-granted per column: select; insert of 4 columns; update of `flushed_seconds` and `updated_at`.

### `save_owned_task_focus_checkpoint(p_expected_user_id, p_task_id, p_client_session_key, p_flushed_total_sec)`

`security invoker`; executable by `authenticated` only. Steps:

1. **Not signed in:** raise `42501`.
2. **`p_expected_user_id ≠ auth.uid()`:** return `owner_mismatch` and write nothing.
3. **Missing task or empty key:** return `bad_request`.
4. **Lock and check:** lock the task (`for update`, RLS-filtered), then lock the caller's own assignment.
   - Task not found: return `task_not_found`.
   - Caller has no assignment: return `not_assignee` and write nothing.
5. **Find the checkpoint row:** insert the key `on conflict do nothing`, then lock the row.
   - If it is missing or owned by another user: return `owner_mismatch`. This happens when the key belongs to someone else, because RLS hides their row.
6. **Add the new part only:** `delta = max(0, min(p_total, 86400) − flushed_seconds)`. If `delta > 0`:
   - Raise `flushed_seconds` by `delta`.
   - On the caller's own assignment: `focus_seconds += delta`, fill `original_estimated_minutes` if empty, and set `status = 'in_progress'` unless the assignment is `done` or the task is cancelled. These are the same rules as today's client checkpoint.
   - The existing assignment triggers re-derive the task summary.

### `record_owned_task_focus_session(p_expected_user_id, …the 11 existing arguments…)`

`security invoker`. Steps:

1. **Not signed in:** raise. **Expected owner differs from `auth.uid()`:** return `owner_mismatch` and write nothing.
2. **If the caller has a checkpoint row for this key:**
   - Counted so far = `max(server flushed, p_checkpoint_sec)`.
   - Unsaved = `max(0, elapsed − counted)`.
   - *(Changed during this review from "server only". A session that paused once before the migration has that pause only in the client's number.)*
3. **Then** call the existing `record_task_focus_session` unchanged: same transaction, same `auth.uid()`, same dedupe on `client_session_key`.

### `update_owned_task_assignment_status(p_expected_user_id, p_task_id, p_status)`

`security invoker`. Not signed in: raise. Owner mismatch: return `owner_mismatch`. Otherwise it calls the existing `update_my_task_assignment(p_task_id, p_status, null)`.

### Also in the migration

- Grants `execute` on the three functions to `authenticated` only (revoked from `public` and `anon`).
- Sends `notify pgrst, 'reload schema'`.

## 2. Security guarantees

| Guarantee | Why it holds |
|---|---|
| A task-linked write happens only if the session owner is the account making the request | The check (`p_expected_user_id = auth.uid()`) runs in the same call and transaction as the write. A request's identity is fixed for its whole run. |
| The client-supplied owner grants nothing | All rows are still written as `auth.uid()` under the existing RLS and triggers. The parameter can only make the call refuse. |
| Nobody can add to another account's session key | Insert/select on checkpoints is own-row only. A key owned by someone else is invisible and is treated as `owner_mismatch`. |
| Task-less sessions: nobody can insert one for another user | Unchanged and already enforced by `focus_sessions_insert_own` (`auth.uid() = user_id`). Now also covered by the SQL test (case 5). |
| The same interval from two tabs is counted once | `flushed_seconds` is per session and only grows. The delta is computed under a row lock. |
| No privilege escalation | Every function is `security invoker` with `search_path = ''`. Nothing is `security definer`. |

## 3. Compatibility with the current schema (from the migrations)

| Depends on | Present in | OK |
|---|---|---|
| `public.tasks`, RLS `tasks_update_member`, table grant update | 20261123 / 20261130 | ✓ (`for update` needs UPDATE privilege + update policy) |
| `public.task_assignees`, policy `task_assignees_update_self`, column grants `status, estimated_minutes, original_estimated_minutes, focus_seconds` | 20261219 | ✓ |
| `task_assignees_before_write`: allows an update by the row's own user | 20261219 | ✓ |
| `record_task_focus_session(uuid,uuid,text,int,int,int,int,text,text,timestamptz,timestamptz)` | 20261219 (latest definition) | ✓ (called positionally with the same 11 arguments) |
| `update_my_task_assignment(uuid,text,int)` | 20261219 | ✓ |
| `focus_sessions` + `client_session_key unique` + own-row RLS | 20261201 | ✓ |
| Suspension freeze triggers on `tasks` / `task_assignees` | 20261231150000 | ✓ (a suspended Space raises `space_suspended`, as today; the new table is not Space content) |

- No later migration redefines these functions or the `focus_sessions` policies.
- `20261224` only replaced the `task_assignees` **select** policy.

## 4. Potential regressions (checked)

| Case | Result |
|---|---|
| Viewer, or someone not assigned to the task | The client skips the checkpoint before calling (unchanged). Finalize goes through the same old function. **No change.** |
| Suspended Space | Same error as today (the freeze trigger). **No change.** |
| Sessions over 24 h | The cap is 86400 s; the timer's maximum is 180 minutes. **Not reachable.** |
| Session that paused before the migration and finishes after it | Handled by `max(server, client)`. Without that change it would have double-counted that one session. |
| Old cached browser tabs | They keep calling the old functions and still work, but without the guard until reloaded. |
| PostgREST schema cache not reloaded yet | The client sees `PGRST202`, re-checks the session, and uses the old function. **Same as before the migration.** |
| Existing `focus_sessions` rows | Not read or changed. The new guard applies only to new calls. |
| `focus_session_checkpoints` growth | One row per session that had a pause; no cleanup job. Small. |

## 5. Idempotency and rollback

**Re-running the migration** is safe:
- `create table if not exists`
- `drop policy if exists` / `create policy`
- `create or replace function`
- repeated revoke/grant

**Rollback.** Run on DEV only if needed. The app then falls back automatically (`PGRST202`):

```sql
begin;
drop function if exists public.update_owned_task_assignment_status(uuid, uuid, text);
drop function if exists public.record_owned_task_focus_session(uuid, uuid, uuid, text, int, int, int, int, text, text, timestamptz, timestamptz);
drop function if exists public.save_owned_task_focus_checkpoint(uuid, uuid, text, int);
drop table if exists public.focus_session_checkpoints;
notify pgrst, 'reload schema';
commit;
```

**After a rollback:**
- No task progress is lost. Checkpoint seconds already added stay in `task_assignees.focus_seconds`.
- Only the per-session totals are dropped.
- A session still running across the rollback falls back to the client's own checkpoint number.

## 6. Prerequisites and read-only checks for DEV (before applying)

**Must already be applied on DEV:**
- `20261201190000_focus_task_lifecycle`
- `20261219120000_task_assignees` (memory: applied and tested on DEV)
- `20261231150000_space_suspension_freeze` (memory: applied on DEV)

**Read-only checks**, to paste in the DEV SQL editor. They change nothing:

```sql
-- The functions this migration calls exist with the expected signatures
select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('record_task_focus_session', 'update_my_task_assignment');
-- Not applied yet (expect 0 rows)
select to_regclass('public.focus_session_checkpoints');
-- Existing focus history: counts only (no personal data)
select count(*) as rows, count(*) filter (where task_id is null) as taskless,
       count(distinct client_session_key) as keys, count(*) filter (where client_session_key is null) as no_key
from public.focus_sessions;
```

**SQL test** `supabase/tests/focus_session_owner_guard.test.sql` (extended in this review):
- **1:** B cannot finalize, checkpoint or change status for A.
- **2:** checkpoints count once per session.
- **3:** a stale tab's finalize uses the server total; there is exactly one row and it is owned by A.
- **4:** B cannot add to A's key.
- **5:** A can save a task-less session; B cannot insert one for A, nor read it.
- **6:** the old function still records for the owner.
- **7:** anonymous calls are refused.

It always ends with an exception, so nothing is saved.

## 7. What happens next (needs approval)

- **Phase 2:** apply on **DEV only**, then run the SQL test. Per the project rule, the owner applies migrations; the assistant does not run SQL or Supabase commands.
- **Phase 3** needs a signed-in browser: two DEV test accounts that the owner signs in with.
- **Production:** never.
