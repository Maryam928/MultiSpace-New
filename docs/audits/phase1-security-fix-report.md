# Phase 1 security fixes: SEC-01, SEC-02, SEC-03 (2026-12-15)

Source: [full-application-audit-2026-12-15.md](full-application-audit-2026-12-15.md), roadmap phase 1.

Nothing is committed. **No migration was applied and no SQL was run.** The owner applies migrations.

## SEC-01: Editor moving another person's file out of a shared Space (P1)

**Fix (migration `supabase/migrations/20261231190000_files_move_owner_guard.sql`, not applied):**

The migration replaces the trigger function `files_validate_storage_path()` and recreates its trigger. The trigger now also fires on `user_id`.

- An end user can never change `files.user_id` (the uploader).
- A file can be moved to another Space by an end user only when its storage object is in that user's own folder, which means they uploaded it. Others get `42501` with the message "Only the person who uploaded a file can move it to another Space".
- `share-only/` objects keep their existing check.
- These are not blocked:
  - the service role
  - migrations
  - `SECURITY DEFINER` functions
- No policy was changed or weakened.
- The app never changes `workspace_id` or `user_id` of a file, so there is no app behaviour change.
- The migration is idempotent (`create or replace` plus drop/create trigger).

**Test (`supabase/tests/files_move_owner_guard.test.sql`, not run yet):**

| Case | Expected |
|---|---|
| 1a | An Editor moving the owner's file is refused |
| 1b | An Editor changing the uploader is refused |
| 1c | Normal Editor renaming still works |
| 1d | An uploader moving their own file still works |
| 2 | The owner moving their own file between their Spaces works |
| 3 | A removed Editor cannot see the owner's row or storage object |
| 4 | Maintenance (postgres) is not blocked |

The test rolls back; success message: `ALL FILES MOVE OWNER GUARD TESTS PASSED`.

**Status:** code ready. **Verified only after the owner applies it on DEV and the SQL test passes.** Production: not applied.

## SEC-02: planning availability copied into another account (P1)

**Fix (code):**
- `src/lib/planning/availability.js`:
  - The device copy is per account (`ms-planning-availability:<userId>`).
  - Without a user, only the defaults are returned.
  - The old device-wide key is never read again; `discardLegacyAvailability()` removes it.
  - New helpers: `availabilityStorageKey`, `hasStoredAvailability`, `discardLegacyAvailability`.
  - `loadAvailability(userId, storage)` and `saveAvailability(userId, value, storage)` now take the user.
- `src/features/scheduler/usePlanningData.js`: on every account change it
  1. removes the legacy key,
  2. shows that account's own copy or the defaults,
  3. uploads only that account's own device copy when the account has none.
- Callers updated:
  - `useScheduleAlerts.js`
  - `SmartPlanner.jsx`
  - `lib/planning/index.js` (exports)

**Effect for existing users:** the account copy in `planning_availability` is unchanged and loads as before. Only on a deployment without that table ("local" mode) were hours kept solely in the old device-wide key, and those are not carried over. Every current migration set has the table.

**Test:** `scripts/test-availability-storage.test.mjs`, 5 tests, all passing. It covers:
- B never sees A's hours or labels
- the legacy key is ignored and then removed
- signed out
- broken storage

## SEC-03: a slow load showing the previous account's data (P2)

**Fix (code):**
- New `src/lib/loadGuard.js` (`createLoadGuard`). A load counts only while it is the newest one and the same user is still signed in.
- `src/contexts/WorkspaceContext.jsx` `loadData`:
  - Results are written only if the load is still current: after the queries, in `catch`, and in `finally` (for `loading` and `dataUserId`).
  - When the account changes, the previous account's lists are cleared before the new load, so they never show under the new account.
  - The late Suspend migration callback is guarded as well.
- `src/services/hiddenItems.service.js`: the same race existed in the Trash cache.
  - Only the newest request may fill the cache.
  - The cache is emptied when the user changes.
  - `resetHiddenCache()` cancels in-flight loads.

**Test:** `scripts/test-load-guard.test.mjs`, 4 tests, all passing. They include a reproduction of the old bug: A's slow load arrives after B's and is dropped.

## Verification run

| Check | Result |
|---|---|
| `npm test` | **228 / 228 pass** (was 219; +5 availability, +4 load guard) |
| `vite build` | Pass (same chunk-size warning as before, PERF-01) |
| `verify-i18n` | Pass (2003 keys) |
| Browser, owner's account signed in (localhost:5174) | Dashboard loads with 4 Spaces. The schedule page opens. Only `ms-planning-availability:<user-id>` remains (the legacy key was removed). No new console errors (old ones were from hot-reload moments during editing). |

## Not verified

- **SEC-01 in a database:** needs the migration applied on DEV plus the SQL test.
- **SEC-03 with a real account switch:** the timing race was reproduced only in a unit-level simulation. A manual check needs two DEV accounts: sign out of A while the Dashboard is loading, sign in as B, and confirm that only B's Spaces appear.
- **SEC-02 with two real accounts on one browser:** the logic is unit-tested, and one account was checked live.

---

# Post-migration verification (DEV), 2026-12-15

The owner reports that `20261231190000_files_move_owner_guard.sql` has been applied. The auditor does not run SQL against any Supabase project; the owner runs the SQL files below in the DEV SQL editor. **The rows below marked PENDING are not verified until her results are recorded here.**

The local dev server (localhost:5174) talks to Supabase project ref `cecthhuotfioljpwpmby`. The owner must confirm this is DEV before any account-switch test.

| # | Check | How | Result |
|---|---|---|---|
| 1 | `files_move_owner_guard.test.sql` (cases 1a–1d, 2, 3, 4) | Owner runs it on DEV | **PENDING** |
| 2 | Live function, trigger and policies | `supabase/tests/files_move_owner_guard.verify.sql` (read-only catalog SELECTs; 11 rows, all must be `ok = true`) | **PENDING** |
| 3 | The uploader cannot be changed | Test case 1b + verify rows 1 and 6 | **PENDING** |
| 4 | An Editor cannot move another user's file | Test case 1a + verify rows 2 and 3 | **PENDING** |
| 5 | Legitimate operations still work | Test cases 1c (Editor rename), 1d (uploader move), 2 (owner move), 4 (maintenance) | **PENDING** |
| 6a | Trash / restore | Re-run `personal_trash.test.sql` (expects "ALL PERSONAL TRASH TESTS PASSED") | **PENDING** |
| 6b | Share Only | Re-run `share_only.test.sql` (expects "ALL SHARE ONLY TESTS PASSED"). Its file writes go through definer functions or keep the uploader's own path, so no change is expected. | **PENDING** |
| 6c | Storage and folders | Re-run `space_files_storage.test.sql` and `file_folders.test.sql` | **PENDING** |
| 7 | Account switch, SEC-02 / SEC-03 | Two DEV test accounts, signed in by the owner in the in-app browser | **PENDING**: no DEV test accounts provided yet |
| 8 | No data from A in B, including delayed responses | Same as 7. A delayed response is reproduced in the unit test `test-load-guard.test.mjs` only. | Unit level only |
| 9 | Full test suite + production build | `npm test`; `vite build` | **PASS**: 228 / 228; build succeeded (chunk-size warning only) |
