# MultiSpace: local test results

- **Environment:** isolated local Supabase stack `multispace-localtest` (API `127.0.0.1:55321`, DB `127.0.0.1:55322`), the real frontend on `127.0.0.1:5180`, and fictional data only.
- **Dates:** 2026-12-15/16.
- **Not tested here:** the hosted project, the deployed site, and real providers (see §7).
- **Rule:** no application code was changed and no assertion was weakened.
  - Test-code mistakes were fixed between runs; each fix is listed in §3.
  - A test that could not run is BLOCKED, never PASS.

> **This is not a claim that the application is fully tested.** See §7 for what is not covered.

## Update: fixes applied and run 4 (2026-12-16)

After the report below, the owner made four product decisions and asked for every finding to be fixed:
- **SEC-08:** an Editor may move a shared task into a Space they can write to.
- **Daily goal:** two separate goals (Dashboard counts tasks completed today; the Focus page counts focus sessions).
- **Journey:** a Completed milestone with no tasks stays Completed and counts its full share.
- **Scope:** fix all 10.

Sections 1–7 below describe the state **before** the fixes and are kept as evidence.

### What changed

| Finding | Fix | Files |
|---|---|---|
| FOCUS-04, FOCUS-05 | a focus session may reference only a task/Space the writer can see; the MIA memory trigger copies names only when the session owner has access | migration `20261231200000_focus_refs_and_journey_media_guards.sql` (+ SQL test `supabase/tests/focus_refs_and_journey_media_guards.test.sql`) |
| JOURNEY-02 | new narrow read policy `journey_media_select_own` for `<uid>/journey/…`; no other policy changed | same migration |
| MIA-01 | "All spaces" leaves out isolated and suspended Spaces | `supabase/functions/mia-chat/index.ts` (`loadAllSpaces`) |
| E2E-10 | viewing the Journey page no longer rewrites milestones; a Completed milestone without tasks counts 100 % of its share | `src/pages/JourneyPage.jsx`, `src/features/journey/journeyProgress.js` (+ unit test) |
| E2E-14 | separate goals with clear names; the Focus goal is saved per user (`ms-focus-goal:<uid>`) and edited with − / + | `src/pages/DashboardPage.jsx`, `src/pages/FocusPage.jsx`, `src/lib/dashboardStats.js` |
| E2E-08 | one shared "my tasks" rule (`myActiveTasks`) for Dashboard, Spaces totals and Resources "All spaces" | `src/lib/taskAssignees.js`, `MySpacesPage.jsx`, `ResourcesPage.jsx`, `DashboardPage.jsx` |
| E2E-09 | inside a Space, a task assigned to me shows my status, as on the global board | `src/pages/TasksPage.jsx` |
| E2E-12 | identical reads within 3 s share one request; the key includes the signed-in user, it is cleared on sign-in change and on every write | `src/lib/requestDedupe.js`, `importantEvents.service.js`, `planningLinks.service.js`, `connectedApps.service.js` |
| SEC-08 | no app change (decision: allowed); the test now checks the allowed move **and** that moves into a non-writable Space or by a Viewer are refused | `local-test/e2e/20-permissions-api.spec.mjs` |

### Results after the fixes

| Run | What | Result | Evidence |
|---|---|---|---|
| SQL | all `supabase/tests/*.sql` on an empty local DB | **26 / 29** pass. The new test passes. `smart_scheduling_journeys_rls` #6 (Journey image) now passes. The 3 remaining failures are the outdated tests listed in §6. | console output of `npm run lt -- db-tests` |
| Run 4 | full Playwright suite, fresh data, 59 tests | 55 pass · 3 fail · 1 blocked | `local-test/results-run4/` |
| Run 4b | E2E-08, E2E-10, E2E-14 after correcting how the tests read the page | E2E-08 PASS, E2E-10 PASS, E2E-14 timed out (values correct) | `local-test/results/` |
| Run 4c | E2E-14 with a longer time limit | PASS | `local-test/results-run4c/` |
| Unit | `scripts/*.test.mjs` (17 files) | all pass | — |
| Build | `vite build` | succeeds | — |

**Run 4's 3 failures were test-reading mistakes, not app bugs:**
- **E2E-08:** the Tasks page numbers count up from 0, and the test read them mid-animation. The page showed the same 4/3 as the other pages.
- **E2E-14:** the Focus history loads after the page, and the test read 0 before it arrived.
- **E2E-10:** it passed, but its regex read "33.3 %" as "3 %". It now expects about 33 %.

**The fix:** the new `readStable()` helper reads until two reads 1 s apart agree. No expected value was loosened, and E2E-10's check is now stricter.

**Final status (59 tests): 57 PASS · 0 FAIL · 1 BLOCKED (MIA-03) · 1 INCONCLUSIVE (SEC-02).**
- SEC-02 still passes without proving anything, because no availability key is ever written in the test. It is not counted as a PASS.
- Key evidence:
  - FOCUS-04/05: insert refused (42501); nothing leaked into memory.
  - JOURNEY-02: upload ok, signed URL ok.
  - MIA-01: Lab Shared, Nour Private and Course Source only.
  - E2E-08: 3 open, 3 completed on every page.
  - E2E-09: Done on both boards.
  - E2E-10: "1 completed · 33.3 % overall".
  - E2E-12: 20 requests, none repeated.
  - E2E-14: tasks 3/3 unchanged; sessions 1/3 → 2/4.
  - SEC-08: the allowed move works; the forbidden moves are refused.

**Still to do:**
- The migration is **not applied to the hosted project**. The owner applies migrations.
- The `mia-chat` Edge Function change takes effect only after it is deployed.
- Nothing is committed.
- §7 (not tested) still applies in full.

## 0. Runs and preserved evidence

| Run | What | Result | Evidence (git-ignored, kept on disk) |
|---|---|---|---|
| SQL | `supabase/tests/*.sql` on an **empty** local DB | 25 / 28 pass | `local-test/results-run1/db-tests.json`, `db-*.log` |
| Run 1 | Playwright, 56 tests | 37 pass · 18 fail · 1 blocked | `local-test/results-run1/` (console log tail, 18 failure folders with screenshot, trace, page snapshot) |
| Run 2 | after test-code fixes, 59 tests | 43 pass · 15 fail · 1 blocked | `local-test/results-run2/` (`results.json`, `summary.md`, HTML report, artifacts) |
| Run 3 | after further test-code fixes, 59 tests | 45 pass · 13 fail · 1 blocked | `local-test/results-run3/` |
| Run 3b | 5 tests re-run after correcting their test code | 3 pass (1 of them inconclusive) · 2 fail | `local-test/results/` |

## 1. Isolation: verified

| Check | Result | Evidence |
|---|---|---|
| Only Supabase host contacted by the app | **127.0.0.1:55321 only** | ISO-01 request log (all runs) |
| Hosted URL in the code served to the browser | **none**; local URL present | ISO-02 |
| Guards refuse a hosted URL, the old 54321 stack, `link`, `db push`, `--linked`, `--db-url` | **all refused** | ISO-03 |
| External hosts attempted during the browser tests (run 2, all UI tests) | only `fonts.googleapis.com` (68 attempts), **all blocked** by the guard; no Supabase host | `blocked-external` annotations in `results-run2/results.json` |
| Hosted project ID or `*.supabase.co` in the generated env, CLI work folder or traces | **none** (only documentation links to supabase.com in config comments) | grep over `local-test/.work` and 15 traces |
| CLI work folder linked to a project | **no** (`.temp` holds only `cli-latest`) | `assertWorkdirUnlinked()` before and after every CLI call |
| API-level tests and the seed script | connect through `readLocalEnv()` → `assertLocalApiUrl()` (local 55321 only) | `local-test/lib/safety.mjs` |
| SQL tests | run only inside container `supabase_db_multispace-localtest` (port 55322); the runner refuses otherwise | `local-test/lib/db-tests.mjs` |
| Old local stack `tagroba` | stopped earlier, **not modified or deleted** | `docker ps -a` |

Nothing was sent to the hosted project:
- no SQL or migrations;
- no deploy;
- no change to the root `.env`.

The developer server on localhost:5174 (connected to the hosted project) was left running as asked. **No test used it.**

## 2. Final result per test (59 Playwright tests)

**Final status:**
- Run 3.
- Then a targeted re-run (3b) of 5 tests whose test code was corrected after run 3: NAV-01, TASK-01, SEC-02, E2E-08 and E2E-10.
- 3b evidence: `local-test/results/`.

| Total | PASS | FAIL | BLOCKED | INCONCLUSIVE |
|---|---|---|---|---|
| **59** | **47** | **10** | **1** | **1** |

### Failed: confirmed application behaviour (10)

| ID | Expected | Actual (evidence) | Exercised by | Kind |
|---|---|---|---|---|
| **SEC-08** | An Editor cannot move the Owner's task to the Editor's own Space | **Moved**, no error; the task left the shared Space | API, real RLS (`tasks_update_member` checks only write access to the old and new Space) | Security (intent was marked unknown in the audit) |
| **FOCUS-04** (new) | Focus time cannot be logged on a task the user cannot see | **Accepted**: the Editor's own row points at the Owner's private task | API, real RLS | Security / integrity (see §4) |
| **FOCUS-05** (new) | That row must not reveal anything | The Editor's **own MIA memory now contains the Owner's private task title "Study chapter 4" and Space name "Nour Private"** | API + real trigger | **Security: confidentiality** (see §4) |
| **MIA-01** | MIA "All spaces" leaves out Isolated and Suspended Spaces | MIA receives Lab Shared, Nour Private, **Nour Isolated, Nour Suspended**, Course Source; its context includes "Isolated secret task" and "Suspended plan task" | Real server code (`loadAllSpaces` + `context.ts`) in Node, local DB | Privacy / feature rule |
| **JOURNEY-02** | The owner can upload and then open a Journey check-in photo | Upload **ok**; signed URL → **"Object not found"**. Control JOURNEY-03 (same steps, `avatars` path) **passes** | API, real Storage | Bug: photos can't be shown (see §5) |
| **E2E-09** | Same task, same person, same status | "Prepare lab report": global board **Done**, Space board **In progress** | UI | Bug / UX |
| **E2E-08** | One open-task count everywhere | Dashboard **4**, Spaces **7**, Resources **8** (run 3b). In run 3 Tasks and Dashboard were both 4. Manual check on fresh data: 3 / 6 / 7. | UI | Bug (metrics) |
| **E2E-10** | A Completed milestone counts toward progress | Every run shows **0% overall**. Also, **opening the Journey page rewrites** a Completed milestone with no tasks to "Not started" in the database (`JourneyPage.jsx:39-56`). | UI + DB check | Bug + silent data change on view |
| **E2E-12** | No resource requested twice per Dashboard load | 31 requests; `important_events` ×5, `important_event_tasks` ×5, `planning_pinned_blocks` ×3, `connected_apps` ×2 | UI request log | Performance |
| **E2E-14** | "Daily goal" means one thing | 3/3 vs 3/3 by coincidence. After +1 focus session: **Dashboard 3, Focus 4**. The Dashboard counts tasks; Focus counts sessions. | UI | Product inconsistency |

### Blocked (1)

| ID | Why |
|---|---|
| MIA-03 | MIA replies need the `mia-chat` Edge Function with Gemini (hardcoded URL, API key). There is no local or mock provider, and running Edge Functions locally would download Deno packages. **Not run.** |

### Inconclusive (1): not counted as PASS

| ID | Why |
|---|---|
| SEC-02 | The run 3b test passed, but neither account had any `ms-planning-availability*` key in the browser. Keys are written only when availability is edited, so there was nothing to compare. **The per-account storage was not proven in the browser.** Unit tests `scripts/test-availability-storage.test.mjs` cover the logic only. |

### Passed (47)

**Isolation**
- ISO-01, ISO-02, ISO-03

**Sign-in and navigation**
- AUTH-01..04 (with negatives)
- NAV-01 (13 pages, no page errors)
- NAV-02

**Tasks and permissions** (Viewer/Editor/non-member rules enforced by real RLS)
- PERM-01..04
- ASSIGN-01 (personal status per assignee)
- ASSIGN-02
- TASK-01 (create → reload → Trash → restore → reload)
- TASK-02, TASK-03

**Files and Trash**
- **SEC-01** (the Editor cannot move the Owner's file or change its uploader; guard message present)
- SEC-01b
- FILE-01..04
- TRASH-01

**Spaces, sharing, chat, notifications**
- SUSP-01, SUSP-02, ISOL-01
- SHARE-01, INV-01, INV-UI-01
- CHAT-01, CHAT-UI-01, NOTIF-01, APPS-01

**Focus**
- **FOCUS-01:** the timer is cleared on sign-out; nothing is saved for the next account.
- **FOCUS-02:** another account's stored timer is never adopted.
- **FOCUS-03:** a row as another user is refused.

**Account switching**
- **SEC-03:** the Owner's held Spaces response is never shown to the Editor.
- **SWITCH-01**
- **E2E-03:** the Owner's held Gmail feed was watched for 8 s after release and never appeared. The Editor's own request went out **before** the release, so the shared in-flight promise was not reused in this flow.
  - This is a PASS **for this reproduction only**.
  - The code still has no user check in `refreshFeed` (`IntegrationsContext.jsx`), so other timings are not proven safe.

**Journey, MIA, interface**
- JOURNEY-03 (control)
- MIA-02 (page renders)
- UI-01 (Arabic/RTL), UI-02 (dark mode survives reload), UI-03-en and UI-03-ar (375 px, 8 pages, no sideways overflow)

## 3. False failures caused by test code (fixed; no assertion weakened)

| Test(s) | Run | Mistake in the test | Fix |
|---|---|---|---|
| NAV-01, UI-03 | 1 | an in-app redirect aborted `page.goto` | `visit()` tolerates ERR_ABORTED |
| TASK-01, TASK-02 | 1 | the Deadline field is required and the test left it empty (TASK-02 therefore passed for the wrong reason) | fill the deadline; TASK-02 now leaves only the title empty |
| SEC-01 | 1 | expected one specific error text; another guard ("Only the Space owner can change the content creator") answered first | assert the refusal and the unchanged row; record the message |
| APPS-01, **E2E-03** | 1 | read the bell menu's default tab; app notifications are on the **Apps** tab (E2E-03 could have passed falsely) | open the Apps tab; E2E-03 now watches continuously |
| FOCUS-03 | 1 | mixed two checks | split into FOCUS-03 and the new FOCUS-04 |
| UI-02, SEC-02, FILE-01 and later UI tests | 1 | **UI-01 saved Arabic on the account** (`profiles.preferred_language`), so later tests ran in Arabic | restore the profile after each UI test; `login()` now fails loudly if a test leaks a language |
| FILE-01 | 1 | the file input exists only inside the upload dialog | open the dialog first |
| UI-03-ar | 1 | had a silent fallback | removed; the Arabic switch must work |
| E2E-08, E2E-10, MIA-02, E2E-09 | 2 | read the page before its data loaded (zeros, NaN, "Loading…") | `waitForMain()` waits for known content |
| NAV-01, UI-03, SEC-02 | 2 | the 60 s limit was too short for 8–13 pages | longer time limit, same assertions |
| TASK-01 | 2–3 | the Trash dialog has a Tasks tab; then the expected toast text differs | open the Tasks tab; check the task left the Trash and is back after reload |
| **E2E-14** | 2 | **passed by coincidence** (both 3/3) | adds one focus session when equal and checks again |
| SEC-02 | 3 | a "How to use your schedule" help dialog blocked the click | close it first |
| E2E-10 (order) | 3 | NAV-01 opens the Journey page first, and that page rewrites the milestone (app behaviour, see E2E-10) | finding documented; the test still asserts the expected behaviour |
| chat_foundation_rls.sql | SQL | counted all conversations; the fictional data added one | SQL tests now run on an **empty** DB (reset → run → reload fixtures) |

## 4. Investigation: focus_sessions ownership (FOCUS-04 / FOCUS-05)

**Can user A insert a session that references user B's task? Yes, and the database accepts it.**

**Policy:** `focus_sessions_insert_own` (migration `20261201190000_focus_task_lifecycle.sql:82-85`):
```sql
create policy "focus_sessions_insert_own" on public.focus_sessions for insert to authenticated
  with check ((select auth.uid()) = user_id);
```
- It checks **only** `user_id`.
- Nothing checks `task_id` or `workspace_id`.
- The foreign keys only require that the task and Space exist.
- Grants: `authenticated` has INSERT.

**The leak:** trigger `trg_focus_sessions_memory_capture` → `public.memory_capture_focus_session()` (`20261212120000_mia_personal_memory.sql`, around lines 245–290).
- It is **`security definer`**, so it bypasses RLS.
- It reads `workspaces.name` and `tasks.title` for the row's IDs **with no access check**.
- It writes them into `memory_events` owned by the **inserting** user.
- That user can read them back (`memory_events_select_own`).

**Reproduction with the fictional accounts (FOCUS-05, `local-test/e2e/40-focus-ownership.spec.mjs`):**
1. Omar (Editor) cannot read Nour's task "Study chapter 4" or her Space "Nour Private". Both checks return 0 rows.
2. Omar turns on MIA memory (`memory_enable`, the app's own RPC).
3. Omar inserts `focus_sessions` with `user_id = Omar`, `task_id = <Nour's task>`, `workspace_id = <Nour's Space>`. **Accepted.**
4. Omar reads his own `memory_events`: `snapshot.task_title = "Study chapter 4"` and `workspace_label = "Nour Private"`.

**Preconditions:**
- the attacker must know the task UUID (and the Space UUID for the name);
- the attacker must have memory turned on.

A former member, or anyone who has seen the IDs (URLs, exports), qualifies.

**Not fixed** (as instructed). **Severity suggestion:** Medium. Confidentiality across accounts, limited by having to know the UUIDs.

**Related:**
- The checkpoint RPCs in `20261231180000_focus_session_owner_guard.sql` do check task access.
- The direct table insert does not.

## 5. Investigation: Journey photo Storage (JOURNEY-02 / JOURNEY-03)

**Through the real local API:**

| Action as the owner | Path | Result |
|---|---|---|
| Upload | `<uid>/journey/<file>` (exactly what `journey.service.js` → `generateStoragePath(userId,'journey',…)` builds) | **allowed** (`space_files_insert_own`: first folder = own uid) |
| Signed URL / read | same | **refused: "Object not found"** (no SELECT policy matches) |
| Control: upload + signed URL | `<uid>/avatars/<file>` | **allowed** |

**Responsible: the Storage read policy, not the app.**
- Migration `20261221120000_owner_shared_trash_visibility.sql:148-170` replaced `space_files_select_own` and `User can select own vault files`.
- Reading your own folder now requires the second folder to be `avatars` or `vault`, **or** a row in `public.files` with that path.
- Journey photos are stored at `<uid>/journey/…` and recorded in `journey_checkin_media`.
  - That path is enforced by its check constraint in `20261209120000_smart_scheduling_journeys.sql:114`.
  - So they match no read rule.
- The repository's own SQL test `smart_scheduling_journeys_rls.test.sql` #6 fails for the same reason.

**Effect in the app:** check-in photos upload, then appear blank. `openImage` shows "could not open image".

**Not fixed.**

## 6. SQL tests (`supabase/tests/*.sql`, empty local DB)

**25 / 28 pass**, including:
- `files_move_owner_guard.test.sql` and `files_move_owner_guard.verify.sql` (SEC-01, **on the local copy**);
- `focus_session_owner_guard`, `share_only`, `personal_trash`, `space_files_storage`, `task_assignees`, `space_suspension_*`.

| Failing file | Cause | Classification |
|---|---|---|
| `smart_scheduling_journeys_rls` #6 | the owner cannot read their Journey image | **Application bug** (§5) |
| `smart_scheduling_journeys_rls` #15, #17 | later migration `20261210130000_important_events_space_member_read` lets Space members read Space-linked events | **Outdated test** (confirm intent) |
| `file_folders` #11 | later migration `20261225130000_editor_shared_content` lets Editors rename shared folders | **Outdated test** |
| `mia_personal_memory` | the test updates a task as a non-assignee Editor; later rule `20261219120000_task_assignees` forbids it | **Outdated test** |

**Not** applied to the hosted project. The hosted project's SEC-01 status remains whatever the owner's own run shows.

## 7. Not tested (or not fully)

- **Hosted project:** auth settings (e.g. "Confirm email", E2E-07), its applied migrations, and its data.
- **Edge Functions in Deno:** `app-feed`, `oauth-*`, `accounts-manage`, `mia-chat`. Real Google, GitHub and Gemini responses; MIA replies (BLOCKED).
- **Connected Apps:** real OAuth connect and disconnect, token refresh, provider errors.
- **E-mail delivery:** sign-up confirmation, password reset, invitations by e-mail.
- **Realtime:** live updates between two open browsers (chat, notifications, Space changes).
- **Not driven through the UI** (only partly via API/SQL): Smart Scheduling and Important Events, Code Vault, Space notes, Share Only publish/update/review, invite accept/decline, contacts accept/remove, Space create/edit/delete/restore, profile and avatar, settings, MIA memory screens.
- **Not exercised:** multi-tab behaviour, offline and slow networks, large data volumes, browsers other than Edge, accessibility beyond roles and labels, the deployed GitHub Pages build.
- **SEC-02** in the browser (inconclusive), **E2E-03** in timings other than the one reproduced, and **E2E-07** (hosted setting).
