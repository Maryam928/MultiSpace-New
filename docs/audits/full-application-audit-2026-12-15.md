# MultiSpace: full application audit (2026-12-15)

**Mode:** audit only. No application code, migration, database object or user data was changed for this audit.

**Evidence levels used in this report:**

| Tag | Meaning |
|---|---|
| **CODE** | Confirmed by reading the code, SQL, policies and triggers in the repository. |
| **EXEC** | Confirmed by running something locally: tests, build, a script. |
| **USER** | Reported by the owner in this session; not independently checked. |
| **UNVERIFIED** | A risk that could not be reproduced here. |

**No signed-in browser session and no database access were available.** Every rendered or live-database statement is therefore UNVERIFIED (see §13).

---

## 1. Executive summary

**The application is structurally sound on the database side:**
- All 102 `SECURITY DEFINER` functions set `search_path`.
- Every table has RLS. The 8 Share Only tables enable it dynamically and revoke all direct access.
- The user-id parameters checked are tied to `auth.uid()`.

**The serious remaining problems are at the edges:**

1. **SEC-01 (P1):** an Editor can permanently take a file out of a shared Space. They then keep access to the uploader's storage object after being removed from the Space. This completes the previously reported "file record pointing at another user's storage path" issue: the fix covers insert and path changes, **not** moving a row to another Space.
2. **SEC-02 (P1):** planning availability, including the labels of unavailable periods, is stored per device. It is **copied into the next account** that signs in on the same browser.
3. **STREAK-01 (P1, known and still open):** the day streak is capped by a 60-day focus window and a 30-day auto-trash of completed tasks.
4. **SEC-03 / PERF-02 (P2):** the Space/task loader has no stale-response guard and reloads everything on every token refresh. A slow load from the previous account can land after an account switch.
5. **MIA-01 (P2):** MIA "All spaces" ignores Isolate and Suspend.

**Testing is the largest structural gap:**
- 219 / 219 unit tests pass. They are pure-logic or simulated.
- There are no React, E2E or live-RLS runs.
- The 38 SQL test files are run by hand by the owner.

## 2. Overall health assessment

| Area | Assessment |
|---|---|
| Database authorization (static) | **Good, with one P1 gap** (SEC-01) and one design question (SEC-08). |
| Client-side user isolation | **Weak spots:** device-wide localStorage keys (SEC-02, SEC-04, SEC-05) and the loader race (SEC-03). |
| Focus timer | Ownership is enforced in code. The database guard is USER-reported applied on DEV, **not production**. The React flow is not tested signed in. |
| Dashboard | The P1 calculations are fixed and unit-tested. The P2/P3 findings are untouched. Live values are not verified. |
| UI / localization | Not visually verifiable (signed out). Static: 48 masculine Arabic imperatives; hardcoded English loaders. |
| Performance | One 2.25 MB JS chunk. Full data reload on token refresh. |
| Tests | Strong pure-logic coverage. Zero component, E2E or automated database coverage. |

## 3. Confirmed issues by severity

| Severity | Count | IDs |
|---|---|---|
| P0 | 0 | — |
| P1 | 3 | SEC-01, SEC-02, STREAK-01 |
| P2 | 8 | SEC-03, SEC-08, MIA-01, PERF-01, PERF-02, FOCUS-01, GOAL-01, DASH-07..17 (counted once as "Dashboard P2 backlog") |
| P3 | 9 | SEC-04, SEC-05, SEC-06, SEC-07, FOCUS-02, FOCUS-03, PERF-03, I18N-01, I18N-02 |

**Unverified risks: 9** (U-1 to U-9, listed after section 14).

---

## 4. Master table

| ID | Feature | Severity | Confirmed / Unverified | Root cause | Migration required |
|---|---|---|---|---|---|
| SEC-01 | Files / Storage | P1 | Confirmed (CODE) | `files_validate_storage_path` skips any update that keeps `storage_path`. `files_update_member` lets an Editor change `workspace_id`. The storage read policy trusts any visible `files` row. | Yes |
| SEC-02 | Scheduling / Auth isolation | P1 | Confirmed (CODE) | `ms-planning-availability` is device-wide. A new account without an account copy uploads the device copy. | No |
| STREAK-01 | Dashboard | P1 | Confirmed (CODE) | The streak is computed from 60 days of sessions plus live tasks; completed tasks are auto-trashed after 30 days. | Yes (proposed function) |
| SEC-03 | Spaces / Auth | P2 | Confirmed (CODE), runtime UNVERIFIED | `loadData` writes its results without checking that the user is still the same. | No |
| SEC-08 | Tasks / Sharing | P2 | Confirmed (CODE); intent unknown | `tasks_update_member` only checks write access to the old and new Space. An Editor can move the owner's task into the Editor's own Space. | Yes, if restricted |
| MIA-01 | MIA | P2 | Confirmed (CODE) | `loadAllSpaces` reads every RLS-visible Space, with no Isolate/Suspend filter. | No |
| PERF-01 | Build | P2 | Confirmed (EXEC) | One 2,247 kB chunk (630 kB gzip). | No |
| PERF-02 | Spaces / Auth | P2 | Confirmed (CODE) | `useEffect(loadData, [loadData, session])`: every `TOKEN_REFRESHED` creates a new `session`, so there is a full non-silent reload. | No |
| FOCUS-01 | Focus Timer | P2 | USER (DEV), not production | The database owner guard exists only where `20261231180000` is applied. Production still has the check-then-write window. | Yes (production, when approved) |
| GOAL-01 | Dashboard / Focus | P2 | Confirmed (CODE) | One per-device number means tasks on the Dashboard and sessions on the Focus page. | Yes, if account-level |
| SEC-04 | Auth isolation | P3 | Confirmed (CODE) | Device-wide keys: `ms-space-roles`, `ms-read-notifications`, `ms-notifications`, `ms-mia-space`. | No |
| SEC-05 | Trash | P3 | Confirmed (CODE) | The legacy local Trash lists (`ms-trash-*`) are migrated into whichever account signs in first. | No |
| SEC-06 | Edge functions / UI | P3 | Confirmed (CODE) | Raw database error text is returned (`accounts-manage`, `oauth-start`, upload toast). | No |
| SEC-07 | Files | P3 | Confirmed (CODE) | Signed URLs live for 1 h and stay valid after access is revoked. | No |
| FOCUS-02 | Focus Timer | P3 | Confirmed (CODE) | Two tabs completing in the same second each toast and chime, and each bump the fallback counter. | No |
| FOCUS-03 | Focus Timer | P3 | Confirmed (SQL) | `focus_session_checkpoints` has no cleanup. | Yes (optional) |
| PERF-03 | Dashboard | P3 | Confirmed (CODE) | The agenda effect re-fetches events, pins and links on every `realTasks` change. | No |
| I18N-01 | Localization | P3 | Confirmed (EXEC grep) | 48 masculine Arabic imperatives (e.g. "ابدأ التركيز", "أضف", "اختر"), plus "أحسنت" and "جاهز" in focus toasts; breaks the gender-neutral rule. | No |
| I18N-02 | Localization / a11y | P3 | Confirmed (CODE) | Hardcoded English: "Restoring your session…", "Loading your profile…", "Loading…" (router), and the aria-label "Dismiss notification". | No |

---

## 5. Feature-by-feature results

### 5.A Authentication and accounts

| Check | Result |
|---|---|
| Route guard | `ProtectedRoute` waits for `loading` and `profileReady`. The return path is limited to `/app…` (open-redirect safe). **CODE ✓** |
| Sign-out | `signOut({ scope: 'local' })`. Workspace, chat and focus state reset on user change. **CODE ✓** |
| Account switch | **SEC-02, SEC-03, SEC-04, SEC-05.** |
| Password reset / confirm | The redirect URL is built from `window.location.origin` plus the deploy base. **Flow UNVERIFIED** (needs email). |
| Loading / error states | Loader labels are English-only (**I18N-02**). |

**SEC-02: planning availability copied into another account (P1, CODE)**

- **Where:**
  - `src/lib/planning/availability.js:17,66-78`: key `ms-planning-availability`, not user-scoped.
  - `src/features/scheduler/usePlanningData.js:80-101`.
- **What happens:**
  1. User A customises working hours and unavailable periods; the periods have free-text labels.
  2. They are saved to localStorage and to A's account.
  3. User B, whose account has **no** availability yet, signs in on the same browser.
  4. `hasLocal` is true, so `savePlanningAvailability(B, loadAvailability())` writes **A's** hours and labels into **B's account**.
- **Expected:** the device copy is used only for the account that wrote it.
- **Affected:** any shared computer. A's private labels are disclosed, and B's schedule is computed on A's hours.
- **Fix:** key the device copy by user (`ms-planning-availability:<uid>`). Import only an unowned legacy copy, and only with consent; or drop the import.
- **Migration:** no. **Test needed:** a unit test of the import decision for an owner mismatch.

**SEC-03: stale load can show the previous account's data (P2, CODE; runtime UNVERIFIED)**

- **Where:** `src/contexts/WorkspaceContext.jsx:74-171` (`loadData`) and `:177-178`.
- **What happens:** `loadData` awaits five queries and then calls `setWorkspaces` / `setTasks` / `setFiles` unconditionally. If the account changes while a load for A is in flight (sign-out, then B signs in, or a switch in another tab), A's results can arrive after B's load and replace B's state. Those rows were fetched with A's token.
- **Fix:** a request id or ref (`if (userIdRef.current !== user.id) return`) before every `set*`.

**SEC-04, SEC-05:** see the master table. The legacy Trash migration is one-time; roles and notification keys affect only UI state (the database still enforces roles).

### 5.B Spaces and sharing

| Check | Result |
|---|---|
| Role boundaries (owner / editor / viewer / non-member) | Enforced by `can_write_space`, `can_view_space_content` and `is_space_owner` (all definer, `search_path` set). **CODE ✓** |
| Share Only tables | RLS on; all privileges revoked; access only through definer RPCs (`20261231120000:190-196`). **CODE ✓** |
| Share Only storage | Separate `share-only/` paths validated by `share_path_allowed_in_workspace`. **CODE ✓** |
| Removing a member | Cleanup triggers exist for assignees, hidden items and memory. **CODE ✓.** Exception: SEC-01. |
| Invitations | Definer RPCs with grants to `authenticated` only. **Flow UNVERIFIED.** |
| Editor moving content out of a shared Space | **SEC-01** (files), **SEC-08** (tasks). |

**SEC-01: an Editor can take a shared file and keep its storage object (P1, CODE)**

- **Vulnerable operation:**
  - `update public.files set workspace_id = '<editor's own Space>' where id = '<file uploaded by the owner in shared Space S>'`
  - The same works through the app's own PostgREST access.
- **Required permission:** Editor in Space S. No other privilege is needed.
- **Why it passes:**
  1. `files_update_member` (`20261225130000_editor_shared_content.sql:10-14`): `using (can_write_space(old S))`, `with check (can_write_space(new P))`. Both are true for the Editor.
  2. `files_validate_storage_path` (`20261231120000_share_only_distribution.sql:840-871`). At line 862, "Moving an existing own file between Spaces keeps its path": any update that keeps `storage_path` returns early, **without checking that the path is the caller's own folder**.
  3. `files_validate_folder`: passes with `folder_id = null`.
- **Effect:**
  - The row disappears from Space S for everyone, including the owner and the uploader.
  - The Editor keeps a row in their private Space pointing at `<uploader-id>/<S>/…`.
  - Storage read policy "Members can read shared space files" (`20261224120000:474-…`) allows any object with a visible `files` row, so the Editor **keeps download access after being removed from S**.
  - MIA (`supabase/functions/mia-chat/files.ts:107`) downloads with the admin client from that same row.
  - If the Editor later deletes the row, the storage cleanup trigger may delete the uploader's object. Not traced end to end: UNVERIFIED.
- **Severity:** P1. It needs a legitimately granted Editor role, but it exceeds that role, survives revocation, and removes content from the owner's Space.
- **Proposed fix (migration):**
  - In `files_validate_storage_path`, when `workspace_id` changes and the path is not `share-only/`, require `split_part(storage_path,'/',1) = auth.uid()::text`, or that the caller is the owner of the source Space.
  - Alternatively, forbid cross-Space moves of rows whose `user_id <> auth.uid()`.
  - Add a SQL test: an Editor moving another member's file is refused; the uploader can still move their own file.
- **Status:** CODE-confirmed; not executed (no database access).

**SEC-08: an Editor can move the owner's tasks to their own Space (P2, intent unknown)**

- **Where:** `tasks_update_member` (`20261130170000_space_roles_readonly.sql:365-368`).
- **Effect:**
  - The task leaves the shared Space.
  - `tasks_after_space_change_assignees` removes assignees who are not eligible in the new Space, so the owner may lose their own assignment and focus totals.
- **Product question:** may Editors move other people's tasks out of a shared Space?

### 5.C Tasks

- **Multi-assignee rules** are database-enforced: personal changes only by the assignee (`tasks_before_update_assignees`, `task_assignees_before_write`). `completed_at` is set once and cleared on reopen. **CODE ✓.** The SQL test exists; the owner ran it on DEV earlier (USER).
- **Auto-trash after 30 days** (`20261227120000`) hides history from client-side metrics. This is the root of STREAK-01.
- **Deleting a task:**
  - `focus_sessions.task_id` becomes null (history kept).
  - `focus_session_checkpoints` rows cascade.
  - Event prep links cascade.
  - **CODE ✓**
- **Conflicting updates:** last write wins on shared task fields (no version column). **UNVERIFIED risk U-1.**

### 5.D Scheduling and calendar

- The engine was not changed or re-audited in depth; it is covered by 4 test files (`test-planning-engine`, `test-smart-planning`, `test-smart-scheduling`, `test-scheduling`).
- **SEC-02** affects schedule correctness for the second account on a device.
- **Time zones:**
  - Dashboard: device-local (tested in 4 time zones).
  - Availability: carries its own `timeZone`.
  - Whether the engine and the Dashboard agree across a DST change: **UNVERIFIED U-2.**
- **Dashboard calendar:** it lists events, pinned blocks and due tasks. It intentionally does **not** show the engine's unpinned proposals (product decision Q4).

### 5.E Focus Timer

| Guarantee | Code level | Database level |
|---|---|---|
| Owner bound at start, never re-derived at save | ✓ `focusOwnership.js`, `FocusContext.jsx` | — |
| A save happens only while the owner is signed in | ✓ live-session check (`persistAsOwner`) | **Task-less sessions:** ✓ always (`focus_sessions_insert_own`). **Task-linked:** ✓ only where `20261231180000` is applied (USER: DEV yes; production **no**). |
| Multi-tab: no double count | ✓ pull before act + `storage` listener | ✓ idempotent checkpoints (DEV only) |
| Sign-out saves first, then notifies on failure | ✓ `prepareSignOut` + toast | atomic RPC |

**Not verified:**
- The whole signed-in React flow.
- The failure toast actually rendering.
- Two real tabs.

**Remaining issues:** FOCUS-01, FOCUS-02, FOCUS-03.

### 5.F Files and storage

| Item | Status |
|---|---|
| 50 MB limit | Client and bucket agree. **CODE ✓** |
| Path ownership on insert / path change | Enforced by the trigger. **CODE ✓** |
| Move between Spaces | **SEC-01** |
| Upload order (storage first, then row, cleanup on failure) | Correct. A tab closed mid-upload leaves an orphan object (**U-3**). |
| Signed URLs | 1 h; **SEC-07** |
| Raw error text in the toast "Database record failed: …" | **SEC-06** |

### 5.G Chat and contacts

- Realtime `messages` is in the publication. Subscriptions are filtered by conversation, or unfiltered for notifications. **Delivery relies on RLS** (Realtime authorizes `postgres_changes` per row). **CODE ✓**
- Duplicate sends are recovered by `client_message_id`. **CODE ✓**
- `search_users`: exact name match, 3–80 characters, limit 10. There is no rate limit (the comment says to add one later). **U-4.**
- Reconnect, unread counts across tabs, and revocation while a chat is open: **UNVERIFIED U-5.**

### 5.H Connected apps

- **Tokens:** encrypted (`_shared/crypto.ts`) into `connected_account_secrets`; OAuth state is CSRF-checked and expires; the redirect is checked against allowed origins. **CODE ✓**
- **`accounts-manage`:** the admin client is scoped by `eq('user_id', user.id)`. **CODE ✓**
- **CORS** is `*`. That is acceptable for bearer-token APIs.
- **Raw error messages** are returned (**SEC-06**).
- **Staleness labelling of external feeds, and provider outages:** **UNVERIFIED U-6** (needs connected accounts).

### 5.I MIA

- **Space and file access are read as the user** (RLS); the attachment rows are fetched with the user client. **CODE ✓**
- **Conversations** are checked by `user_id` and Space before use. **CODE ✓**
- **Rate limits:** per minute and per day. Provider errors are mapped and not leaked. **CODE ✓**
- **MIA has no write tools:** the AI cannot change user data. The only writes are its own conversation and message rows. **CODE ✓**
- **MIA-01:** "All spaces" includes Isolated and Suspended Spaces (`supabase/functions/mia-chat/index.ts:82-91`; no preference filter in `context.ts`).
- **SEC-01 amplification:** attachments are downloaded with the admin client from the row's path.

### 5.J Dashboard

| Metric | Source of truth | Status |
|---|---|---|
| Weekly Rhythm | Personal `completed_at` + local day | Fixed (EXEC unit tests); live UNVERIFIED |
| Focus Time | Own `focus_sessions`, local day | Fixed in code; live UNVERIFIED |
| Day Streak | Completion days + session days | **STREAK-01 open** |
| Completed Today | Personal `completed_at` | Fixed; live UNVERIFIED |
| Today's Goal | Per-user, per-device number | **GOAL-01** (product / data-model decision) |
| Calendar | Events + pinned blocks + due tasks | Fixed; live UNVERIFIED |
| Active Spaces / cards | Workspaces list | DASH-07, 08, 13 open |

---

## 6. Security findings (summary)

| ID | Operation | Required permission | Data / action affected | Fix |
|---|---|---|---|---|
| SEC-01 | Update `files.workspace_id` | Editor | Shared file removed from the Space; storage access persists after revocation | Ownership check in the path trigger (migration) |
| SEC-02 | Sign in on a shared device | None (normal use) | Previous user's availability and labels copied into the new account | User-scoped key; no silent import |
| SEC-03 | Account switch during a load | None (timing) | Previous account's Spaces, tasks and files in memory | Stale-response guard |
| SEC-08 | Update `tasks.workspace_id` | Editor | Owner's task and assignment removed from the Space | Product decision, then policy |
| SEC-04/05 | Shared device | None | UI-only cross-account state | User-scoped keys |
| SEC-06 | Error responses | Any user | Schema names in messages | Map to codes |
| SEC-07 | Signed URL after revocation | Former member holding a URL | Download for up to 1 h | Shorter TTL if required |

**Verified as safe (static):**
- No `SECURITY DEFINER` without `search_path` (102 / 102).
- No table without RLS.
- `are_contacts` and `get_related_profiles` tie their results to `auth.uid()`.
- `share_recipient_has_copy` is not executable by clients.
- The Edge functions verify the JWT before any admin use.

## 7. Database findings

- **SEC-01** (path trigger gap). **SEC-08** (task move policy).
- **FOCUS-03:** checkpoint rows are never removed.
- **Duplicate prevention exists for:**
  - `focus_sessions.client_session_key` (unique)
  - `messages.client_message_id` (recovery)
  - `connected_accounts` (`user_id, app_id`)
- **Indexes:** `focus_sessions (user_id, task_id, ended_at)` cannot serve the Dashboard's `user_id + ended_at` range scan well. This matters only for heavy users. **U-7.**
- **The live schema was not inspected.** All of the above comes from migration files. Drift between the files and DEV or production is possible (**U-8**).

## 8. Cross-feature logic

| Scenario | Result |
|---|---|
| Task deleted during a focus session | The client unlinks; history is kept (`task_id` set null); checkpoints cascade. ✓ CODE |
| Event deleted with prep tasks | Links cascade; tasks stay. ✓ CODE + SQL test |
| Member removed with assignments | The assignee cleanup trigger runs. ✓ CODE. **But** a file they moved out earlier stays accessible (**SEC-01**). |
| One assignee completes | Personal completion; the task is done only when all assignees are. ✓ CODE + tests |
| Sign-out with a pending focus save | Saved for the owner or dropped; notice shown. ✓ CODE; UI UNVERIFIED |
| Tab left open after an account change | Focus timer ✓ (owner checks). Spaces / tasks: **SEC-03**. |
| Task restored from Trash | The retention timer is reset by a trigger. ✓ CODE |
| Isolated Space in global views | Dashboard and planning exclude it ✓. **MIA does not** (MIA-01). |
| Space archived | Select policies hide archived Spaces' tasks and files ✓. In-flight writes are UNVERIFIED (U-9). |

## 9. UI / UX and localization

- **Visual inspection: NOT DONE.** The browser had no signed-in session. Layout, responsiveness, RTL alignment, dark mode, modals and keyboard navigation were not inspected on any authenticated page.
- **Static findings:**
  - **I18N-01:** 48 masculine imperatives, plus the focus toasts "أحسنت" and "جاهز".
  - **I18N-02:** hardcoded English loaders and aria labels.
  - `verify-i18n` passes (2003 keys). That proves the keys match, not that the UI is localized.
  - Previous DASH-18/19/20/21/22 are still open.

## 10. Performance

- **PERF-01:** 2.25 MB main chunk. Same as DASH-17; not fixed.
- **PERF-02:** a full reload with loading state on every token refresh (about hourly). This also re-runs the Trash migration check and `ensureHiddenLoaded({ force: true })`.
- **PERF-03:** Dashboard agenda re-fetches.
- **Realtime:** each subscription returns a `removeChannel` cleanup (13 cleanups found for 7 channels). Leaks UNVERIFIED.
- **Lint and type-check:** not available. ESLint resolves an external config (`D:\eslint.config.js`) that fails on a missing package, and the project has no type-check.

## 11. Test coverage gaps

| Gap | Impact |
|---|---|
| No React component or integration tests (no jsdom or testing-library) | The `runTransition` crash was caught only in the browser. `FocusContext`, `UserMenu`, `DashboardPage` and `WorkspaceContext` flows are untested. |
| No E2E | Sign-in, switching, sharing and uploads have never been run automatically. |
| Database tests are manual (`supabase/tests/*.sql`, run by the owner) | No CI evidence. `verify-rls.mjs` needs credentials. |
| Ownership tests are simulations | `test-focus-ownership` and `test-focus-multitab` use a fake database that copies the rules; they are not the real one. |
| Untested areas | Files service, chat service, invites, Share Only client flows, connected apps, MIA Edge function. |
| Missing regression tests for this audit's findings | SEC-01 (SQL), SEC-02 (unit), SEC-03 (unit), MIA-01. |

**Local results:**
- `npm test` 219 / 219 pass.
- `vite build` passes, with the chunk warning.
- `verify-i18n` passes.

## 12. Previous findings: current status

| Previous ID | Status | Note |
|---|---|---|
| DASH-01 Weekly Rhythm timezone | **Resolved in code** | Unit-tested in 4 time zones; live UNVERIFIED |
| DASH-02 Focus Time | **Resolved in code** | Now from `focus_sessions`; live UNVERIFIED |
| DASH-03 Day Streak | **Partially resolved** | Derived now; STREAK-01 cap remains |
| DASH-04 Done today `updated_at` | **Resolved in code** | |
| DASH-05 Goal NaN / no UI | **Resolved in code**, data model open | GOAL-01 |
| DASH-06 Calendar | **Resolved in code** | |
| DASH-07..14, 16 | **Still open** | Not in scope of the P1 work |
| DASH-15 Multi-tab focus | **Resolved in code** | Pull + `storage` sync; DEV database idempotency (USER) |
| DASH-17 Bundle | **Still open** | = PERF-01 |
| DASH-18..22 | **Still open** | DASH-19 is part of I18N-01 |
| DASH-23 No Dashboard tests | **Partially resolved** | `dashboardStats` tested; the page is not |
| DASH-24 Others' unassigned tasks | **Open** (spec) | |
| Follow-up BUG-F1 (cross-account timer) | **Resolved in code** | React flow not run signed in |
| Follow-up BUG-F2 (fallback counter meaning) | **Still open** | Low impact |
| Focus security M-1/M-2/M-3 | **Resolved on DEV (USER)**, open in production | FOCUS-01 |
| "File record pointing to another user's path" | **Partially resolved** | Insert and path-change fixed; **move path open** (SEC-01) |

## 13. Blocked by missing authentication or DEV access

1. **Every authenticated page,** visually and interactively: all of section 4 of the request, in both LTR and RTL, at all screen sizes.
2. **Live RLS:**
   - Owner / editor / viewer / Share Only / non-member reads and writes.
   - Membership revocation.
   - SEC-01 and SEC-08 execution.
3. **The live schema:** whether DEV and production match the migration files (U-8); whether `20261231180000` is active on DEV (USER says yes) and production (no).
4. **Focus Timer signed in:** two accounts, two tabs, sign-out with a failed save, the toast.
5. **Dashboard values** against real rows.
6. **Integrations:** connected apps with real providers; MIA with a real key and quota.
7. **Email flows:** password reset, confirmation.
8. **Performance** with realistic data, slow networks and leak profiling.

## 14. Remediation roadmap (not started)

| Phase | Issues | Why first | Migration |
|---|---|---|---|
| **1. Security** | SEC-01, SEC-02, SEC-03 | Cross-user access and leakage | SEC-01 |
| **2. Data integrity and decisions** | STREAK-01, GOAL-01, SEC-08 (decision), MIA-01, FOCUS-01 (production rollout, when approved) | Wrong numbers, ambiguous rules | STREAK-01, GOAL-01, SEC-08 (if restricted) |
| **3. Reliability and performance** | PERF-02, PERF-01, FOCUS-02, PERF-03, Dashboard P2 backlog (DASH-07..16) | User-visible glitches | No |
| **4. Polish** | I18N-01, I18N-02, SEC-04, SEC-05, SEC-06, SEC-07, FOCUS-03, DASH-18..24 | Low impact | FOCUS-03 optional |
| **5. Test infrastructure** (in parallel) | Component tests, E2E with DEV test accounts, CI for SQL tests | Prevents regressions like the `runTransition` crash | No |

### Unverified risks (counted in §3)

| ID | Risk |
|---|---|
| U-1 | Concurrent edits to shared task fields: last write wins (no version check) |
| U-2 | DST / timezone agreement between the scheduler and the Dashboard |
| U-3 | Orphan storage objects when a tab closes mid-upload |
| U-4 | `search_users` enumeration without a rate limit |
| U-5 | Chat reconnect, unread counts across tabs, revocation while open |
| U-6 | Connected-app feeds shown as live while stale; provider outage UX |
| U-7 | Focus history query index for heavy users |
| U-8 | Live schema drift from the migration files |
| U-9 | Writes in flight while a Space is archived |

---

## Everything that could not be inspected or verified, and why

| Item | Why |
|---|---|
| All signed-in UI (layout, RTL, dark mode, responsive, keyboard, modals) | The in-app browser has no session; the auditor does not enter passwords |
| Live RLS, storage and Realtime behaviour; SEC-01 and SEC-08 execution | No database access; must not run SQL against DEV or production without approval |
| Live schema state and drift | Same |
| `20261231180000` status | Owner reported DEV applied + test passed (USER); production is not applied; not independently checked |
| Focus Timer end-to-end (two accounts, tabs, failed sign-out save, toast) | Needs two signed-in DEV test accounts |
| Dashboard numbers against data | Needs a signed-in session and data |
| Connected apps, OAuth, MIA generation | Needs provider accounts and keys |
| Password reset and confirmation emails | Needs a mailbox |
| Lint / type-check | ESLint config outside the project is broken; no TypeScript |
| Performance and memory profiling | Needs a signed-in session and realistic data |
| Storage cleanup trigger behaviour after SEC-01 (could it delete the uploader's object?) | Not traced end to end |
