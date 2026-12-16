# Focus Timer: final security review

**Date:** 2026-12-15

**Scope:** focus session ownership, multi-tab correctness, and sign-out. No other feature was changed.

## 1. Database write path (investigated)

| Write | How it runs | Whose row |
|---|---|---|
| Task-less session | PostgREST `upsert` into `focus_sessions` with `user_id = owner`. RLS `focus_sessions_insert_own`: `with check (auth.uid() = user_id)`. | **Atomic already.** The database refuses the row if the request is not the owner. |
| Task session (Stop / Complete / Skip / Reset / Switch) | RPC `record_task_focus_session`, `security invoker`. Inserts the session row and updates the caller's `task_assignees` row in one transaction. | **`auth.uid()` at request time.** The owner is not checked. |
| Pause checkpoint | Client reads `tasks.focus_seconds`, then writes it back plus the delta. The trigger `tasks_before_update_assignees` moves the difference into the **caller's** assignment. | **`auth.uid()` at request time.** Read-modify-write, not idempotent. |
| Status → in_progress on Start / Resume | RPC `update_my_task_assignment` (`auth.uid()`). | **`auth.uid()` at request time.** |

**Conclusion:** the client check (`persistAsOwner`) narrows the window but cannot close it. Three task-linked writes need database enforcement.

## 2. Issues confirmed and fixed in code (no migration)

### F-1 Multi-tab stale copy, double-counted focus time (confirmed and reproduced)

**Root cause:**
- Each tab kept its own in-memory timer and never read the shared copy after loading. There was no `storage` listener and no re-read before acting.
- The database receives only what a tab says is unsaved (`elapsed - checkpointFlushedSec`).
- A tab acting on an old copy re-sends time that another tab already saved.

**Reproduced** in `scripts/test-focus-multitab.test.mjs`:
- Tab 1 pauses at 10 minutes; tab 2 (old copy) stops at 12 minutes. **1320 s are saved for a 12-minute session.**
- Two tabs pause the same session: **1200 s** are saved for 10 minutes.

**Fix (in `FocusContext.jsx` and `focusOwnership.js`):**
- **Pull:** before every action (start, pause, stop, reset, skip, preset, task change, phase completion, sign-out), the tab takes the latest stored copy of the **same owner** (`pullSharedState`).
- **Push:** a `storage` listener follows writes from other tabs of the same account. Adopting a copy has no side effects; the tab that made the change saved it.
- Another account's copy is never adopted.

**After the fix:** all four tab sequences in the tests count each second once.

### F-2 Owner sent with every task-linked write (client side of the migration)

- `FocusContext` passes the session owner (`ownerUserId`) with finalize, checkpoint and status writes.
- The service calls the owner-guarded functions (`record_owned_task_focus_session`, `save_owned_task_focus_checkpoint`, `update_owned_task_assignment_status`).
- Until the migration is applied, those functions are missing (`PGRST202`). The service then re-checks the live session and only then uses the old call.
- A refused or skipped write rolls back the optimistic task update (`WorkspaceContext`).
- The pause checkpoint payload now includes `flushedTotalSec`, the session total after the pause.

## 3. Issues that require a database migration

**Migration:** `supabase/migrations/20261231180000_focus_session_owner_guard.sql`. It is **not applied**.

**Test:** `supabase/tests/focus_session_owner_guard.test.sql`. Run it on DEV; it rolls back and saves nothing.

| ID | Issue | Migration fix |
|---|---|---|
| M-1 | The account can change between the client check and a task-linked write, so the write lands on the next account. | Owner-guarded entry points take `p_expected_user_id` and refuse **inside the same call** unless `auth.uid() = p_expected_user_id`. A request's identity cannot change while it runs, so check and write are atomic. The parameter is not trusted for authorization: rows are still written as `auth.uid()` under the existing RLS and triggers, so it can only make the call refuse. |
| M-2 | Two tabs acting at the same instant, from the same old copy, still double-count. No browser-side sync can serialize them. | `focus_session_checkpoints` stores, per session key, the seconds already added. A checkpoint adds only `max(0, total - already_added)`, and finalize uses the server total. Simulated in tests; the SQL is covered by the SQL test. |
| M-3 | Pause checkpoint is read-modify-write, so two concurrent checkpoints can lose one update. | The new checkpoint RPC locks the task and assignment rows and adds inside the database. |

**What the migration does not change:**
- The old functions stay, so old clients keep working.
- No existing row changes.
- No RLS policy is weakened.
- The new table has own-row RLS.

## 4. Sign-out with an active task-linked session (reviewed; behaviour unchanged)

| Check | Result | Evidence |
|---|---|---|
| Saved under the original owner | **Yes.** It is sent while the owner is still signed in, with the owner id. After the migration, the database also refuses any other account. | `prepareSignOut`, `persistAsOwner`, owner-guarded RPC |
| Status change matches Stop | **Yes.** It is the same `stopFocusTimer` result and the same RPC, which sets the owner's assignment to `todo`, or `done` if no time is left. | `record_task_focus_session` |
| A failed save cannot change status silently | **Yes for status.** The session row and the status change happen in one RPC transaction: both or neither. The client rolls back its optimistic update on error or skip. **But** the failure itself is silent on sign-out (see below). | RPC body; `WorkspaceContext.finalizeFocusSession` |
| Sign-out cannot transfer the session | **Yes.** The timer is detached and storage cleared **before** saving. The next account starts fresh; later writes are refused (client check now, database after the migration). | `prepareSignOut`, `focusStateForAuth`, `test-focus-ownership` |

**Decision (owner, 2026-12-15): show a notice after sign-out.**
- `prepareSignOut` now returns `{ hadSession, saved }`.
- If a running session could not be saved (refused, error, or no answer within 4 s), the login page shows an error toast once:
  - EN: "Focus session wasn't saved"
  - AR: "لم يتم حفظ جلسة التركيز"
- Sign-out itself is unchanged and the session is still never transferred.
- A duplicate (already saved by another tab) or a deleted task counts as saved.

## 5. Tests and verification

| Test | Kind | Result |
|---|---|---|
| `scripts/test-focus-multitab.test.mjs` (13) | **Simulation.** Two tabs share a storage object; two fake write paths: current, and the migration's logic. | 13 / 13 pass |
| `scripts/test-focus-ownership.test.mjs` (20) | **Simulation.** Ownership rules, plus a fake database that copies the RLS check, unique key and `auth.uid()` behaviour. | 20 / 20 pass |
| `npm test` (all) | Unit | **219 / 219 pass** (was 206) |
| `vite build` | Build | passes |
| Service wiring in the browser | **Real modules** (`tasks.service.js` + the app's Supabase client), with `rpc` / `getSession` / `from` **stubbed**, so nothing was sent | As account B with a session owned by A: the owner-guarded RPCs are called with `p_expected_user_id = A` and refused. With the migration missing (`PGRST202`) and B signed in, the old RPC is **not** called. With A signed in, it falls back to the old RPC. |
| App load after the changes | Browser, signed out | Login page loads; no new console errors |
| `supabase/tests/focus_session_owner_guard.test.sql` | **Real database test**, written but **not run** | needs DEV + migration |

**Not tested against a real authenticated Supabase session:**
- Every database behaviour above.
- The `FocusContext` React flow with a signed-in user. Only the modules and the signed-out page load were exercised.

## 6. Remaining (unverified or residual)

- **Before the migration:** the check-then-write race (M-1) and simultaneous-tab double counting (M-2) remain, within a window of milliseconds.
- **Phase completion in two tabs at the same second:**
  - Database rows are deduplicated by session key.
  - The device fallback counter, used only when session records cannot be read, may count twice.
  - Both tabs may chime or toast.
- **Checkpoint table growth:** `focus_session_checkpoints` keeps one small row per session that had a pause. There is no cleanup job.
- **Not checked live:** the signed-in two-tab flow and the sign-out flow have not been run.
