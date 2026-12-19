# MultiSpace: logic and behaviour audit

- **Date:** 2026-12-19. **Code:** branch `theme-refresh`, commit `b431f91` plus the uncommitted work in the folder.
- **Environment:** isolated local stack `multispace-localtest`, fictional accounts only. The hosted project was never used.
- **Changes:** no application code, migration, policy or existing test was changed. File checksums taken at the start match at the end. New files are only this report and `local-test/audit/`. The local test runs also overwrote the logs in `local-test/results/`.

## Fix status

BUG-01, BUG-02, BUG-03, BUG-19 and BUG-28 are fixed by `supabase/migrations/20261231230000_privacy_and_permission_fixes.sql` (regression test: `supabase/tests/privacy_and_permission_fixes.test.sql`). Verified on the local stack only; **not applied to the hosted project yet**.

BUG-04 to BUG-09, BUG-17 and BUG-33 (focus time) are fixed by `supabase/migrations/20261231240000_focus_time_fixes.sql` and by changes in `src/contexts/FocusContext.jsx`, `src/contexts/WorkspaceContext.jsx` and `src/features/focus/` (tests: `supabase/tests/focus_time_fixes.test.sql`, `scripts/test-focus-pending.test.mjs`). Also verified locally only; the migration is not applied and the code is not published.

BUG-10, BUG-11, BUG-21, BUG-22 and BUG-26 (wrong numbers and blocked work) are fixed in the app code only, no migration (tests: `scripts/test-wrong-numbers.test.mjs`, J-02, J-03, J-07, S-05, R-01, X-02, UT-08, UT-13). Verified locally; not published.

BUG-12 to BUG-16, BUG-18, BUG-20, BUG-23 to BUG-25, BUG-27, BUG-29 to BUG-32 and BUG-35 to BUG-41 (safe saving, shared Spaces, account choices, small fixes) are fixed by `supabase/migrations/20261231250000_safe_saving_and_access_fixes.sql` and the app code (tests: `supabase/tests/safe_saving_and_access_fixes.test.sql`, `scripts/test-safe-saving.test.mjs`, and the audit cases UT-14, UT-15, R-07, R-08). Verified locally; the migration is not applied and the code is not published.

BUG-34 is left as it is: going from "In progress" back to "To do" after a partial session is the documented behaviour, so F-08 still fails on purpose. P-11 (an Editor can delete the Owner's items permanently) still fails too: it is a product decision, not counted as a bug.

**Audit cases adjusted for the new code paths** (the expected result stayed the same): T-13 and N-01 now pass the version the form was opened with, as the real forms do; V-02, FI-04, UT-02 and UT-03 cut the connection at the new save functions, not only at the tables; FI-04 also accepts the new `linkError` (the file itself is saved) and requires that the cut really happened; J-04 uses the app's own function for the next position; UT-05 and UT-07 wait for the page to finish loading; DB-01 counts the focus time kept for people who left a task.

**Order when publishing:** apply the migrations `...230000`, `...240000`, `...250000` in this order, then publish the code. The code also runs on a database without `...250000`, but then without the one-step save, the conflict warning for tasks, live task changes and account-wide colours.

**Final local run after all fixes:**

| Suite | Result |
|---|---|
| Unit tests | 285 of 285 pass |
| SQL tests, all migrations from an empty database | 31 of 34 files pass; the other 3 are the same outdated ones as before (section 2.2) |
| Audit service and database scripts | 127 pass, 3 fail: P-11 and F-08 (above), and DB-01, which counts a file row the R-03 browser case makes on purpose without an uploaded file |
| Audit browser cases | 39 of 39 pass |
| Existing browser tests | 78 pass, 4 fail, 1 skipped (MIA-03, needs an outside service). TASK-01 and E2E-12 failed while two suites ran together and pass when run alone. FOCUS-01 and UI-01 failed before the fixes too: they read the page while it still says "Loading" |

Not tested: real Google, GitHub and email services, two real devices, and the new code on a database without `...250000`.

The results below describe the state before the fixes.

## Summary

| | Result |
|---|---|
| New audit cases | 162 executed: 111 PASS, 51 FAIL |
| Bugs | 41: P0 0, P1 5, P2 26, P3 10 |
| Existing unit tests | 267 of 267 pass |
| Existing SQL tests | 28 of 31 files pass; the other 3 look outdated (section 2.2) |
| Existing browser tests | 78 pass, 4 fail, 1 skipped on the first run; 2 of the 4 passed when run again |

No P0 was found: people outside a Space, and anonymous visitors, read nothing in any test. The most serious problems are deleted files that stay in storage, a Viewer bypass on trashed items, and focus time that is lost or counted twice.

**Reproducibility.** Every bug was reproduced by an automated check. The service and database checks ran at least twice with the same result, except FI-12, which ran once correctly. These browser checks ran once correctly: UF-03, UF-04, UF-05, UT-01, UT-03, UT-05, UT-07, X-02, X-05, R-01, R-02, R-03, R-04. UT-07 and X-02 are also confirmed by P-12 and J-02.

## 1. Feature coverage

| Area | Covered | Not covered |
|---|---|---|
| A. Accounts | Sign in, wrong password, duplicate email, password change, reset request, expired session, logout, account deletion | Email delivery, opening the reset link, Google sign-in |
| B. Spaces | Roles, area access, invites, removal, Share Only, Isolate, Suspend, deletion | Every button of the people window |
| C. Tasks | Create, edit, assignees, estimates, trash, duplicates, simultaneous edits, limits | List, table and calendar views in depth |
| D. Schedule | Quantities, deadlines, hours, priorities, dependencies, pins, conflicts, Cairo clock change, dragging | Two people moving the same task at once |
| E. Events | Create, preparation, blocking time, permissions, isolation | Reminder delivery |
| F. Focus | Full life cycle, offline, refresh, logout, two accounts | A laptop that really sleeps |
| G. Journeys | Both progress modes, order, check-ins, photos, linked and reassigned tasks | Two people editing one Journey |
| H. Files and apps | Upload, folders, move, trash, storage, linked tasks, app links, Code Vault | Very large real uploads, real Google and GitHub data |
| I. Chat and sharing | Requests, messages, unread, privacy, invites, Share Only | Long loss of the live connection |
| J. MIA and Dashboard | Dashboard numbers, MIA page, "All spaces" context | MIA answers (BLOCKED) |
| K. Settings and languages | 24 pages in English and Arabic, direction, dark mode, phone width, persistence | Wording quality, every theme |

## 2. Executed tests

### 2.1 New audit cases

| ID | Case | Result | Checked at |
|---|---|---|---|
| P-ANON-workspaces | anonymous reads nothing from workspaces | PASS | service + DB |
| P-ANON-tasks | anonymous reads nothing from tasks | PASS | service + DB |
| P-ANON-files | anonymous reads nothing from files | PASS | service + DB |
| P-ANON-file_folders | anonymous reads nothing from file_folders | PASS | service + DB |
| P-ANON-space_notes | anonymous reads nothing from space_notes | PASS | service + DB |
| P-ANON-workspace_members | anonymous reads nothing from workspace_members | PASS | service + DB |
| P-ANON-task_assignees | anonymous reads nothing from task_assignees | PASS | service + DB |
| P-ANON-important_events | anonymous reads nothing from important_events | PASS | service + DB |
| P-ANON-journeys | anonymous reads nothing from journeys | PASS | service + DB |
| P-ANON-focus_sessions | anonymous reads nothing from focus_sessions | PASS | service + DB |
| P-ANON-messages | anonymous reads nothing from messages | PASS | service + DB |
| P-ANON-conversations | anonymous reads nothing from conversations | PASS | service + DB |
| P-ANON-profiles | anonymous reads nothing from profiles | PASS | service + DB |
| P-ANON-connected_accounts | anonymous reads nothing from connected_accounts | PASS | service + DB |
| P-ANON-app_notifications | anonymous reads nothing from app_notifications | PASS | service + DB |
| P-ANON-mia_conversations | anonymous reads nothing from mia_conversations | PASS | service + DB |
| P-ANON-memory_events | anonymous reads nothing from memory_events | PASS | service + DB |
| P-ANON-planning_availability | anonymous reads nothing from planning_availability | PASS | service + DB |
| P-OUT-tasks | outsider reads nothing of the shared Space (tasks) | PASS | service + DB |
| P-OUT-files | outsider reads nothing of the shared Space (files) | PASS | service + DB |
| P-OUT-space_notes | outsider reads nothing of the shared Space (space_notes) | PASS | service + DB |
| P-OUT-task_assignees | outsider reads nothing of the shared Space (task_assignees) | PASS | service + DB |
| P-OUT-workspace_item_visibility | outsider reads nothing of the shared Space (workspace_item_visibility) | PASS | service + DB |
| P-OUT-connected_apps | outsider reads nothing of the shared Space (connected_apps) | PASS | service + DB |
| P-01 | Viewer: insert/update/delete task refused | PASS | service + DB |
| P-02 | Viewer: cannot add notes/files/folders/apps/dependencies | PASS | service + DB |
| P-03 | Viewer (read-only): cannot put an Important Event on the shared Space schedule | FAIL | service + DB |
| P-04 | Editor creates, edits a shared task; Owner sees it | PASS | service + DB |
| P-05 | Member cannot raise own role or view permissions | PASS | service + DB |
| P-06 | Editor cannot take ownership, archive, rename or delete the Space | PASS | service + DB |
| P-07 | A shared task the Owner moved to Trash is not readable by a Viewer | PASS | service + DB |
| P-08 | Viewer cannot bypass that by adding their own "hidden" row | FAIL | service + DB |
| P-09 | Viewer without "tasks" access learns nothing about a task, even from a known id | FAIL | service + DB |
| P-10 | Viewer areas respected (tasks/files off, notes on) | PASS | service + DB |
| P-11 | Editor permanently deletes an item created by the Owner (bypassing Trash) | FAIL | service + DB |
| P-12 | Editor trashes, Owner restores → visible again for everyone | FAIL | service + DB |
| P-13 | Removed Editor reads nothing of the Space | PASS | service + DB |
| P-14 | Removed Editor cannot open the file they uploaded, replace or delete it | PASS | service + DB |
| P-15 | Assignment removed with the member; task remains with the Owner | PASS | service + DB |
| P-16 | Events of a removed member leave the Space schedule, or stay manageable | FAIL | service + DB |
| P-17 | Suspended Space: writes frozen for everyone; resume restores | PASS | service + DB |
| P-18 | Non-member cannot use a Space through RPCs | PASS | service + DB |
| P-19 | Internal SECURITY DEFINER helpers are not callable by users | PASS | service + DB |
| P-20 | RLS is on for every public table | PASS | service + DB |
| T-01 | New task gets its creator as assignee | PASS | service + DB |
| T-02 | Two assignees: task is done only when both are done; reopening works | PASS | service + DB |
| T-03 | Both assignees finish at the same moment → task is done once | PASS | service + DB |
| T-04 | Invalid values refused by the database | PASS | service + DB |
| T-05 | Service: createTask refuses a deadline before "Available from" | FAIL | service + DB |
| T-06 | createTask: if setting assignees fails, no task is left behind (or it is reported) | FAIL | service + DB |
| T-07 | updateTask: failing assignment part does not half-save shared fields | FAIL | service + DB |
| T-08 | Two people edit the same task at once: no silent overwrite | PASS | service + DB |
| T-09 | Cancelled task: assignee progress never un-cancels it | PASS | service + DB |
| T-10 | Moving a task to another Space keeps one valid assignee and drops links | PASS | service + DB |
| T-11 | Member made Viewer then Editor again keeps the work they logged | FAIL | service + DB |
| F-01 | Stop after 10 of 60 minutes → 50 left, 600 s saved, one history row | PASS | service + DB |
| F-02 | Three 40-second sessions add up to exactly 2 minutes | PASS | service + DB |
| F-03 | Same session sent twice (double click / two tabs) counts once | PASS | service + DB |
| F-04 | Pause checkpoint then finish: no double count | PASS | service + DB |
| F-05 | Pause checkpoint LOST (network) then finish: time still counted on the task | FAIL | service + DB |
| F-06 | Focus on a task of a Space that gets suspended mid-session keeps the time | FAIL | service + DB |
| F-07 | A very short session on a task with no estimate does not complete it | FAIL | service + DB |
| F-08 | A task already "in progress" stays so after a partial session | FAIL | service + DB |
| F-09 | Focus for another user id is refused | PASS | service + DB |
| F-10 | Absurd session length (30 days) is refused or capped | FAIL | service + DB |
| F-11 | Two assignees focus: each has own remaining; task total is the sum | PASS | service + DB |
| T-12 | Task list is complete above 1000 tasks | FAIL | service + DB |
| J-01 | Equal mode: 1 of 2 tasks in one of two milestones = 25% | PASS | service + DB |
| J-02 | Weighted mode: finishing a 60-min task (of 60+60) through Focus = 50% | FAIL | service + DB |
| J-03 | Weighted mode: 30 of 60 min done by focus on one of two tasks does not raise/lower the other share wrongly | FAIL | service + DB |
| S-01 | Every estimate is fully planned, no overlap, inside working hours | PASS | service + DB |
| S-02 | Done, cancelled and zero-estimate tasks are never planned | PASS | service + DB |
| S-03 | "Available from" respected | PASS | service + DB |
| S-04 | Deadline that cannot fit gives a warning | PASS | service + DB |
| S-05 | Event time is left free (with and without a duration) | FAIL | service + DB |
| S-06 | Preparation is planned before the event | PASS | service + DB |
| S-07 | Dependency order respected; a cycle is reported | PASS | service + DB |
| S-08 | Only my own part is planned: task I finished is gone, colleague's is not mine | PASS | service + DB |
| S-09 | A fixed (pinned) time is kept; pinned over an event is reported | PASS | service + DB |
| S-10 | Cairo summer-time change (30 Apr 2027): working hours keep the same clock time | PASS | service + DB |
| S-11 | 200 tasks plan stays correct and quick | PASS | service + DB |
| D-01 | Tasks finished today are counted by personal completion | PASS | service + DB |
| D-02 | Streak: yesterday + today + gap = 2 | PASS | service + DB |
| D-03 | Focus total for the day: duplicates and other accounts ignored | PASS | service + DB |
| A-01 | Shared task shows as done for me when I finished my part | PASS | service + DB |
| J-04 | Deleting a middle milestone keeps positions unique for the next one | FAIL | service + DB |
| J-05 | Another account cannot read or link to my Journey | PASS | service + DB |
| J-06 | Removed member keeps control of a Journey tied to that Space | FAIL | service + DB |
| FI-01 | Upload stores both the object and the row | PASS | service + DB |
| FI-02 | Empty, oversized and nameless files are refused | FAIL | service + DB |
| FI-03 | Upload refused by the database leaves no orphan object | FAIL | service + DB |
| FI-04 | Upload + "create linked task": a failed task is reported | FAIL | service + DB |
| FI-05 | Upload + linked task (normal): task is created and linked | PASS | service + DB |
| FI-06 | Rename, folder move, folder delete keep the file | PASS | service + DB |
| FI-07 | File moved to another Space stays downloadable | PASS | service + DB |
| FI-08 | File pointing at another person's object is refused | PASS | service + DB |
| FI-09 | Permanent delete removes row and (through the job) the object | FAIL | service + DB |
| FI-10 | Deleting a Space cleans its files | PASS | service + DB |
| FI-11 | Task deleted for good: linked file keeps a clean reference | PASS | service + DB |
| AP-01 | Connected App links: unsafe addresses refused in app and in the database | FAIL | service + DB |
| AP-02 | App schemes like vscode:// and protocol links behave | PASS | service + DB |
| C-01 | Not contacts: chat refused | PASS | service + DB |
| C-02 | Both send a request at the same time → one relationship | PASS | service + DB |
| C-03 | Conversation opened twice is the same one | PASS | service + DB |
| C-04 | Messages: same message sent twice is stored once; empty and 4001 chars refused | PASS | service + DB |
| C-05 | Unread count matches the database and clears after reading | PASS | service + DB |
| C-06 | Third person cannot read, post or mark read | PASS | service + DB |
| C-07 | Cannot post in someone else's name; messages cannot be edited or deleted | PASS | service + DB |
| C-08 | Contact removed: history readable, new messages refused | PASS | service + DB |
| I-01 | Invite → decline gives nothing; invite → accept gives access; accepting twice refused | PASS | service + DB |
| I-02 | Revoked invite cannot be accepted | PASS | service + DB |
| I-03 | Share Only copy is independent: changing it never changes the source, and the reverse | PASS | service + DB |
| AC-01 | Delete my account: nothing of the person remains, shared Space of others survives | PASS | service + DB |
| DB-01 | Integrity: no orphans or contradictory rows in the local data | FAIL | service + DB |
| ST-01 | Row deleted → uploader can remove the object | FAIL | service + DB |
| ST-02 | App "delete permanently" (with its cleanup worker) removes the object | FAIL | service + DB |
| ST-03 | Failed upload clean-up: orphan object removed | FAIL | service + DB |
| ST-04 | Editor's file deleted by the Owner → object removed | FAIL | service + DB |
| J-07 | a check-in saved at 00:30 in Cairo is dated with the Cairo day | FAIL | service + DB |
| N-01 | two people edit the same note: the second save does not silently erase the first | FAIL | service + DB |
| T-13 | two people edit the same task: the second full save does not silently undo the first | FAIL | service + DB |
| V-01 | Code Vault: upload two versions, only the newest chosen one is current | PASS | service + DB |
| V-02 | Code Vault: "make current" that fails half-way is reported and leaves one current version | FAIL | service + DB |
| V-03 | Code Vault: same version name twice is refused | FAIL | service + DB |
| V-04 | Code Vault: deleting a project also deletes its ZIP files from storage | PASS | service + DB |
| FI-12 | convert a file to a task: a failed link is reported | FAIL | service + DB |
| AU-01 | sign up with an email that already exists makes no second account and keeps the password | PASS | service + DB |
| AU-02 | wrong password and unknown email give the same answer | PASS | service + DB |
| AU-03 | password reset request does not reveal whether an email exists | PASS | service + DB |
| AU-04 | changed password: old one stops working | PASS | service + DB |
| UF-01 | Start, pause, resume, stop: only running time counts | PASS | browser + DB |
| UF-02 | Full 25 minutes completes once and starts a break | PASS | browser + DB |
| UF-03 | 10 min without a task, then a task, 5 more: total stays 15 min | FAIL | browser + DB |
| UF-04 | Running task marked Done elsewhere: time already spent is kept | FAIL | browser + DB |
| UF-05 | Stop while offline: session is not lost | FAIL | browser + DB |
| UF-06 | Pause while offline, reconnect, resume, stop: all time reaches the task | FAIL | browser + DB |
| UF-07 | Refresh while running; phase ending while closed is recorded once | PASS | browser + DB |
| UF-08 | Logout while running saves for the owner; next login starts clean | PASS | browser + DB |
| UF-09 | Rapid clicks on Stop save one session | PASS | browser + DB |
| UF-10 | Custom minutes 0, -5, 99999, 1.5 ignored; 45 accepted | PASS | browser + DB |
| UT-01 | Three scripted clicks on Create in the same instant make one task | FAIL | browser + DB |
| UT-02 | Create while offline: clear error, form kept, retry makes one task | PASS | browser + DB |
| UT-03 | Server saved but reply lost, then retry: no duplicate | FAIL | browser + DB |
| UT-04 | Slow answer of Space A never replaces tasks of Space B | PASS | browser + DB |
| UT-05 | Member removed while the app is open: content leaves the screen | FAIL | browser + DB |
| UT-06 | Editor demoted while the form is open: nothing is saved | PASS | browser + DB |
| UT-07 | Editor trashes, Owner restores: Editor sees the task again | FAIL | browser + DB |
| UT-08 | Task finished through Focus can still be edited | FAIL | browser + DB |
| UT-09 | Real mouse double click on Create makes one task | PASS | browser + DB |
| X-01 | Space, two assignees, focus, complete, schedule, Journey, task status | PASS | browser + DB |
| X-02 | Weighted Journey: one of two equal tasks finished shows 50% | FAIL | browser + DB |
| X-03 | Journey task handed to someone else: progress follows the new assignee | PASS | browser + DB |
| X-04 | Switching accounts: nothing of account A on 8 main pages or in stored keys | PASS | browser + DB |
| X-05 | Change from another device is shown after a reload | PASS | browser + DB |
| X-06 | Expired session returns to the login page | PASS | browser + DB |
| R-01 | Events of an Isolated Space stay out of the general schedule | FAIL | browser + DB |
| R-02 | Theme and notification choices follow the account | FAIL | browser + DB |
| R-03 | Undo of a trashed file while offline does not claim success | FAIL | browser + DB |
| R-04 | Deleting a Journey that fails keeps its photos | FAIL | browser + DB |
| R-05 | Dashboard numbers match the database | PASS | browser + DB |
| R-06-en | 24 pages open in English without a page error | PASS | browser + DB |
| R-06-ar | 24 pages open in Arabic without a page error | PASS | browser + DB |

Notes:

- **DB-01** failed only because four of my own test records had no stored file. Its first run, before those records existed, found no inconsistency. It is not a bug.
- **P-11** is listed as a decision (section 5), not a bug.
- **X-03** checks the progress only, not whether the Journey owner is told about the change.
- **UF-01** and **UF-06** first failed because of a wrong button locator in my test. The results above are from the corrected run.

### 2.2 Existing tests that failed

| Test | Finding |
|---|---|
| FOCUS-01 | Failed twice. In the first run the text was read while the page still said "Loading". UF-08 checks the same rule and passes. Likely test timing. |
| UI-01 | Failed twice. The first run counted only 11 Arabic letters. R-06-ar passes. Likely test timing. |
| FOCUS-02, E2E-12 | Failed once under load, passed when run again. E2E-12 saw two repeated Dashboard requests in the first run. |
| `file_folders` #11 | Expects an older rule: Editors may now rename folders. |
| `smart_scheduling_journeys_rls` #15, #17 | Expect an older rule: members may now read Space events. |
| `mia_personal_memory` line 288 | Conflicts with the later assignee guard. |

## 3. Confirmed bugs

### P1

#### BUG-01: Permanently deleted files stay in storage

- **Feature:** Files / Trash
- **Steps:** Upload a file, then delete it permanently (or let the Owner delete an Editor's file).
- **Expected:** The row and the stored object are both removed.
- **Actual:** The row goes, the object stays. `remove()` returns 0 objects and no error. The cleanup job stays `pending`.
- **Impact:** Privacy: content the person believes is gone still exists, and storage use keeps growing.
- **Files:** `src/services/hiddenItems.service.js:221`, `src/services/files.service.js`, storage SELECT policies on `space-files`
- **Evidence:** ST-01, ST-02, ST-04, FI-09
- **Note:** Cause: the storage SELECT policy needs the `files` row, which is already deleted, and storage only deletes what the caller can see.

#### BUG-02: Viewer can read a task the Owner put in the Trash

- **Feature:** Spaces / permissions
- **Steps:** As Viewer, read the ids in `workspace_item_visibility`, insert your own row in `user_hidden_items` with that id, then select the task.
- **Expected:** Trashed shared items stay unreadable for a Viewer.
- **Actual:** The Viewer reads the title ("Secret trashed task").
- **Impact:** Permission bypass by any member, through the API.
- **Files:** `supabase/migrations/20261225130000_editor_shared_content.sql:137-155`, `20261211120000_personal_trash_and_storage_cleanup.sql:63`
- **Evidence:** P-08
- **Note:** The `files` policy has the same clause (read in code, not executed).

#### BUG-03: Member without access to Tasks can learn a task title

- **Feature:** Spaces / permissions
- **Steps:** As a member whose Tasks area is off, insert a `user_hidden_items` row with a known task id.
- **Expected:** Refused, with nothing revealed.
- **Actual:** The row is accepted and the returned label contains the task title.
- **Impact:** Information leak across an access setting. The task id must already be known.
- **Files:** Insert policy and `user_hidden_items_validate()` in `20261211120000_personal_trash_and_storage_cleanup.sql`
- **Evidence:** P-09

#### BUG-04: Focus session is lost when Stop is pressed offline

- **Feature:** Focus
- **Steps:** Start a session, lose the connection, press Stop, reconnect, reload.
- **Expected:** The session is kept and sent later.
- **Actual:** Message "Could not save focus session". No row is ever saved and there is no retry.
- **Impact:** The worked time is lost for good.
- **Files:** `src/contexts/FocusContext.jsx:260-290`
- **Evidence:** UF-05

#### BUG-05: Choosing a task mid-session counts the time twice

- **Feature:** Focus
- **Steps:** Focus 10 min without a task, choose a task, focus 5 more, stop.
- **Expected:** 900 s in total.
- **Actual:** Two rows, 601 s and 903 s: 1504 s for 900 s of work.
- **Impact:** Wrong focus history, Dashboard totals and remaining time.
- **Files:** `src/contexts/FocusContext.jsx`
- **Evidence:** UF-03

### P2

#### BUG-06: Running task marked Done elsewhere discards the session

- **Feature:** Focus
- **Steps:** Focus 12 min on a task, mark it Done in another tab.
- **Expected:** The 12 minutes are saved.
- **Actual:** The timer is cleared and no session row exists.
- **Impact:** Lost time.
- **Files:** `src/contexts/FocusContext.jsx:391-405`
- **Evidence:** UF-04

#### BUG-07: A lost pause checkpoint leaves time off the task

- **Feature:** Focus
- **Steps:** Pause while offline, reconnect, resume, stop after 15 min in total.
- **Expected:** Task: 900 s, 45 min left.
- **Actual:** History 900 s, task 300 s, 55 min left.
- **Impact:** History and task disagree permanently.
- **Files:** `supabase/migrations/20261231180000_focus_session_owner_guard.sql`, `src/contexts/FocusContext.jsx`
- **Evidence:** F-05, UF-06

#### BUG-08: Suspending a Space mid-session loses the focus time

- **Feature:** Focus / Spaces
- **Steps:** Start focus on a task, Owner suspends the Space, finish.
- **Expected:** The personal history is kept.
- **Actual:** Refused (`space_suspended`), 0 rows.
- **Impact:** Lost time.
- **Files:** `supabase/migrations/20261231180000_focus_session_owner_guard.sql`
- **Evidence:** F-06

#### BUG-09: Five seconds of focus completes a task with no estimate

- **Feature:** Focus / Tasks
- **Steps:** Task with estimate 0, focus for 5 s.
- **Expected:** The task stays open.
- **Actual:** Status becomes Done.
- **Impact:** False completion in the Dashboard and Journey.
- **Files:** `supabase/migrations/20261231180000_focus_session_owner_guard.sql`
- **Evidence:** F-07

#### BUG-10: Weighted Journey progress is wrong after Focus

- **Feature:** Journeys
- **Steps:** Two 60-min tasks, weighted mode, finish one through Focus, open the Journey.
- **Expected:** 50%.
- **Actual:** 1.6% on screen. Focusing 50 min on an unfinished task moves 50% to 85.7%.
- **Impact:** The main Journey number is misleading.
- **Files:** `src/features/journey/journeyProgress.js:19-21` (uses the remaining estimate, not `original_estimated_minutes`)
- **Evidence:** J-02, J-03, X-02

#### BUG-11: A task finished through Focus cannot be edited

- **Feature:** Tasks
- **Steps:** Finish a task with Focus, open Edit, change the title, Save.
- **Expected:** The title is saved.
- **Actual:** The estimate field holds 0 and the browser refuses it. Nothing is saved.
- **Impact:** Editing is blocked until a false estimate is typed.
- **Files:** `src/features/tasks/components/TaskModal.jsx:363`, `src/lib/taskAssignees.js:26`
- **Evidence:** UT-08

#### BUG-12: Retry after a lost reply creates a duplicate task

- **Feature:** Tasks
- **Steps:** The server saves the task but the reply is lost; press Create again.
- **Expected:** One task.
- **Actual:** Two tasks.
- **Impact:** Duplicates on weak connections.
- **Files:** `src/services/tasks.service.js`
- **Evidence:** UT-03
- **Note:** Chat messages already avoid this with `client_message_id`.

#### BUG-13: Create reports failure although the task was saved

- **Feature:** Tasks
- **Steps:** Create a task whose assignee step is refused.
- **Expected:** Nothing saved, or a clear partial result.
- **Actual:** An error is returned while one task exists (`partial: true`).
- **Impact:** A retry makes duplicates.
- **Files:** `src/services/tasks.service.js:300`
- **Evidence:** T-06

#### BUG-14: Edit can be half saved

- **Feature:** Tasks
- **Steps:** Edit the title and choose an assignee that is refused.
- **Expected:** All or nothing.
- **Actual:** Error returned, title already changed.
- **Impact:** Screen and database disagree.
- **Files:** `src/services/tasks.service.js`
- **Evidence:** T-07

#### BUG-15: The second full save silently undoes the first

- **Feature:** Tasks / Notes
- **Steps:** Two people open the same note or task; B saves, then A saves the old copy.
- **Expected:** A warning or a merge.
- **Actual:** Accepted without a warning. B's note text and B's task title are gone.
- **Impact:** Lost work between teammates.
- **Files:** `src/services/spaceNotes.service.js`, `src/pages/TasksPage.jsx:182`
- **Evidence:** N-01, T-13
- **Note:** Saving only different fields is safe (T-08).

#### BUG-16: Task lists stop at 1000 rows

- **Feature:** Tasks
- **Steps:** Account with 1200 tasks.
- **Expected:** All tasks, or a notice.
- **Actual:** 1000 received, no notice.
- **Impact:** Missing work for very large accounts.
- **Files:** `src/services/tasks.service.js`
- **Evidence:** T-12

#### BUG-17: Changing a member to Viewer erases their logged task time

- **Feature:** Spaces / Tasks
- **Steps:** Member logs 20 min, Owner makes them Viewer, then Editor again.
- **Expected:** 1200 s kept on the task.
- **Actual:** 0 s.
- **Impact:** Data loss from a role change.
- **Files:** `supabase/migrations/20261219120000_task_assignees.sql:533,594`
- **Evidence:** T-11

#### BUG-18: Restored item stays hidden for the Editor who trashed it

- **Feature:** Trash
- **Steps:** Editor trashes a shared task, Owner restores it.
- **Expected:** Visible for everyone.
- **Actual:** The Editor still does not see it.
- **Impact:** The task silently disappears for one person.
- **Files:** `supabase/migrations/20261225130000_editor_shared_content.sql:64-91`
- **Evidence:** P-12, UT-07

#### BUG-19: Viewer can add Important Events to a shared Space

- **Feature:** Events / permissions
- **Steps:** As Viewer, insert an Important Event for the Space through the API.
- **Expected:** Refused.
- **Actual:** Saved, and the Owner sees it.
- **Impact:** Breaks read-only access. The interface blocks it.
- **Files:** `supabase/migrations/20261209120000_smart_scheduling_journeys.sql:24`
- **Evidence:** P-03

#### BUG-20: Events of a removed member cannot be deleted

- **Feature:** Events
- **Steps:** Member adds an event, Owner removes the member, Owner deletes the event.
- **Expected:** The Owner can remove it.
- **Actual:** Owner: 0 rows. Creator: refused.
- **Impact:** An event nobody can manage stays on the schedule.
- **Files:** `supabase/migrations/20261209120000_smart_scheduling_journeys.sql:24`
- **Evidence:** P-16

#### BUG-21: Events without a duration do not block time

- **Feature:** Schedule
- **Steps:** Event with no duration inside working hours, build the plan.
- **Expected:** Time kept free (it is drawn as 30 min).
- **Actual:** Work is planned on top of it.
- **Impact:** Schedule conflict.
- **Files:** `src/lib/planning/busy.js:18`
- **Evidence:** S-05

#### BUG-22: Events of an Isolated Space appear in the general schedule

- **Feature:** Schedule / Isolate
- **Steps:** Isolate a Space that has an event, open the general schedule.
- **Expected:** Hidden, like its tasks.
- **Actual:** Tasks hidden, event shown. The Dashboard hides it correctly.
- **Impact:** Isolation is inconsistent.
- **Files:** `src/features/scheduler/components/SmartPlanner.jsx:293`
- **Evidence:** R-01
- **Note:** The reminders hook uses the same unfiltered list (read in code only).

#### BUG-23: Removed member keeps seeing the open Space

- **Feature:** Spaces
- **Steps:** Member has the Space open, Owner removes them.
- **Expected:** Content leaves the screen.
- **Actual:** Still shown 8 s later; gone after a reload.
- **Impact:** Already loaded content stays visible. New reads are refused.
- **Files:** `src/contexts/WorkspaceContext.jsx:236` (listens to UPDATE only)
- **Evidence:** UT-05

#### BUG-24: Removed member cannot rename their own Journey

- **Feature:** Journeys
- **Steps:** Journey tied to a shared Space, member is removed, rename it.
- **Expected:** The owner of the Journey can edit it.
- **Actual:** Visible, but refused.
- **Impact:** Personal data gets stuck.
- **Files:** Policies on `journeys`
- **Evidence:** J-06

#### BUG-25: Failed Journey delete still destroys its photos

- **Feature:** Journeys
- **Steps:** Delete a Journey while the delete request fails.
- **Expected:** Nothing removed.
- **Actual:** The Journey stays, the photo is gone.
- **Impact:** Data loss on a failed action.
- **Files:** `src/pages/JourneyPage.jsx:196-206`
- **Evidence:** R-04

#### BUG-26: Check-in gets yesterday's date after midnight

- **Feature:** Journeys
- **Steps:** Save a check-in at 00:30 Cairo time.
- **Expected:** 20 December.
- **Actual:** 19 December.
- **Impact:** Wrong day for 2 to 3 hours every night.
- **Files:** `src/services/journey.service.js:40`
- **Evidence:** J-07

#### BUG-27: "Create linked task" can fail without a message

- **Feature:** Files
- **Steps:** Upload with a linked task while the task request fails.
- **Expected:** The failure is reported.
- **Actual:** Success, no task.
- **Impact:** The person believes the task exists.
- **Files:** `src/services/files.service.js:273-296`
- **Evidence:** FI-04

#### BUG-28: Failed upload leaves the stored object behind

- **Feature:** Files
- **Steps:** Upload that the database refuses.
- **Expected:** Object removed.
- **Actual:** One orphan object remains.
- **Impact:** Hidden storage use and private content left behind.
- **Files:** `src/services/files.service.js`
- **Evidence:** FI-03, ST-03
- **Note:** Same cause as BUG-01.

#### BUG-29: Undo says "File restored" when it was not

- **Feature:** Files
- **Steps:** Trash a file, lose the connection, press Undo.
- **Expected:** An error message.
- **Actual:** "File restored"; still hidden in the database.
- **Impact:** False success.
- **Files:** `src/pages/FilesPage.jsx:336-341`; same pattern in `src/pages/DashboardPage.jsx` (read only)
- **Evidence:** R-03

#### BUG-30: "Make current" can leave a project with no current version

- **Feature:** Code Vault
- **Steps:** The second of three requests fails.
- **Expected:** An error, one current version.
- **Actual:** No error, 0 current versions.
- **Impact:** Inconsistent data, false success.
- **Files:** `src/services/codeVault.service.js:444-478`
- **Evidence:** V-02

#### BUG-31: Theme and notification choices follow the device, not the account

- **Feature:** Settings
- **Steps:** A chooses dark and turns a reminder off, signs out, B signs in.
- **Expected:** B keeps their own choices; A gets dark on another device.
- **Actual:** B gets A's choices. A on a clean device is light, although the profile stores dark.
- **Impact:** Wrong settings between accounts; the stored theme is never read.
- **Files:** `src/contexts/ThemeContext.jsx`, `src/pages/SettingsPage.jsx:29,117`
- **Evidence:** R-02

### P3

#### BUG-32: Deadline before "Available from" is accepted outside the form

- **Feature:** Tasks
- **Steps:** Save through the service or the API.
- **Expected:** Refused.
- **Actual:** Accepted.
- **Impact:** A task that can never be planned.
- **Files:** `src/services/tasks.service.js`
- **Evidence:** T-05

#### BUG-33: No limit on session length

- **Feature:** Focus
- **Steps:** Send a 30-day session through the API.
- **Expected:** Refused or capped.
- **Actual:** 2,592,000 s accepted.
- **Impact:** Totals can be spoiled.
- **Files:** `supabase/migrations/20261231180000_focus_session_owner_guard.sql`
- **Evidence:** F-10

#### BUG-34: "In progress" goes back to "To do" after a partial session

- **Feature:** Focus
- **Steps:** Focus 10 of 60 min on an In progress task.
- **Expected:** Stays In progress.
- **Actual:** To do.
- **Impact:** Confusing status.
- **Files:** `supabase/migrations/20261231180000_focus_session_owner_guard.sql`
- **Evidence:** F-08

#### BUG-35: Duplicate milestone positions after a delete

- **Feature:** Journeys
- **Steps:** Delete the middle of three milestones, add one.
- **Expected:** Unique positions.
- **Actual:** 0, 2, 2.
- **Impact:** Order and locking may be ambiguous.
- **Files:** `src/pages/JourneyPage.jsx:75`
- **Evidence:** J-04

#### BUG-36: Empty files are accepted

- **Feature:** Files
- **Steps:** Upload a 0-byte file.
- **Expected:** Refused.
- **Actual:** Accepted.
- **Impact:** Useless entries.
- **Files:** `src/services/files.service.js:68`
- **Evidence:** FI-02

#### BUG-37: Database accepts `javascript:` app links

- **Feature:** Connected Apps
- **Steps:** Insert the link through the API.
- **Expected:** Refused.
- **Actual:** Accepted. The app form refuses it.
- **Impact:** Missing second layer of protection. Opening such a link was not tested.
- **Files:** `connected_apps` table
- **Evidence:** AP-01

#### BUG-38: Convert file to task ignores a failed link

- **Feature:** Files
- **Steps:** The link request fails.
- **Expected:** Reported.
- **Actual:** Success, file not linked.
- **Impact:** Broken relation.
- **Files:** `src/services/files.service.js:448`
- **Evidence:** FI-12

#### BUG-39: Two versions can have the same name

- **Feature:** Code Vault
- **Steps:** Upload v2 twice.
- **Expected:** Refused.
- **Actual:** Accepted.
- **Impact:** Confusing history.
- **Files:** `code_versions` table
- **Evidence:** V-03

#### BUG-40: Changes from another device appear only after a reload

- **Feature:** Tasks
- **Steps:** Finish a task elsewhere with the page open.
- **Expected:** Updates by itself.
- **Actual:** Old status 6 s later; right after a reload.
- **Impact:** Stale screen. May be accepted behaviour.
- **Files:** `src/contexts/WorkspaceContext.jsx`
- **Evidence:** X-05 (note)

#### BUG-41: Create has no guard against clicks in the same instant

- **Feature:** Tasks
- **Steps:** Three scripted clicks in one instant.
- **Expected:** One task.
- **Actual:** Three tasks. A real double click makes one.
- **Impact:** Low: not reproduced with a real mouse click.
- **Files:** `src/features/tasks/components/TaskModal.jsx`
- **Evidence:** UT-01

## 4. Cross-feature scenarios

| Scenario | Result |
|---|---|
| 1. Space, tasks, assignees, schedule, focus, Dashboard, Journey | Works in equal mode (X-01, with Dashboard numbers in R-05). Weighted mode fails (BUG-10). |
| 2. Event, preparation, conflict, rescheduling | Covered by S-05 to S-09 and the 21 existing schedule tests, not as one single run. Fails for events without a duration and for isolated Spaces. |
| 3. Share, change role, revoke | The database blocks access at once (P-13, P-14). An open screen does not update (BUG-23). |
| 4. Task, milestone, new assignee, completion | Progress follows the new assignee (X-03). |
| 5. Focus, refresh, logout, login | Ownership is right (UF-07, UF-08), checked in separate tests. Moving between Spaces mid-session was not tested. |
| 6. Two accounts on one device | Content is separate on 8 pages (X-04). Theme and notification choices are not (BUG-31). |

Three patterns explain many bugs:

1. **One action, several requests.** There is no rollback when a later request fails (BUG-13, BUG-14, BUG-27, BUG-30, BUG-25).
2. **The remaining estimate is used as the task size.** Focus reduces it, so Journey weight and the edit form break (BUG-10, BUG-11).
3. **Success is shown without checking the result** (BUG-29, BUG-27, BUG-38).

## 5. Security and permissions

- **Holds:** 18 tables closed to anonymous visitors; outsiders read nothing; members cannot raise their own role; removed members lose all reads; suspended Spaces are frozen; row security is on for every public table.
- **Fails:** BUG-01, BUG-02, BUG-03, BUG-19, BUG-37.
- **Decisions needed:**
  - An Editor can permanently delete the Owner's items and skip the Trash (P-11). A migration says this is intended for files.
  - Deleting an account also deletes tasks that person created in other people's Spaces. This is documented behaviour.

## 6. Database integrity

- The first integrity check, covering seven kinds of contradiction, found none.
- Two assignees finishing at the same moment complete the task once (T-03). The same session sent twice counts once (F-03).
- Weak points: focus history and task time can disagree (BUG-07), orphan stored files (BUG-01, BUG-28), no current version (BUG-30), duplicate positions (BUG-35).

## 7. Not tested

| Item | Status | Reason |
|---|---|---|
| MIA answers | BLOCKED | Needs the external AI service |
| Google and GitHub connection and sync | BLOCKED | Needs real providers; edge functions are off locally |
| Email delivery and links | BLOCKED | No real delivery in the local environment |
| Hosted project and live site | NOT TESTED | Forbidden by the brief. Whether deleted files also remain there is unknown. |
| Viewer bypass on files | NOT TESTED | Seen in the policy only; executed for tasks |
| Connection loss while dragging in the schedule | NOT TESTED | Not reached |
| Two people editing one Journey or moving one schedule block | NOT TESTED | Not reached |
| Focus while moving between Spaces | NOT TESTED | Not reached |
| Safari, Firefox, real phones | NOT TESTED | Chromium only |

## 8. Fixing order

1. **Privacy and access:** BUG-01, BUG-02, BUG-03, BUG-28, BUG-19. First check, read-only, whether the hosted project also holds leftover files.
2. **Focus time:** BUG-04, BUG-05, BUG-06, BUG-07, BUG-08, BUG-09, BUG-17.
3. **Wrong numbers and blocked work:** BUG-10, BUG-11, BUG-26, BUG-21, BUG-22.
4. **Safe saving:** BUG-12, BUG-13, BUG-14, BUG-15, BUG-25, BUG-27, BUG-29, BUG-30.
5. **Shared Spaces and accounts:** BUG-18, BUG-20, BUG-23, BUG-24, BUG-31, BUG-16.
6. **All P3 items.**

Add a regression test with each fix. The scripts in `local-test/audit/` already reproduce the bugs: `node local-test/audit/<file>`, or `npx playwright test -c local-test/audit/playwright.audit.config.mjs` with the local app running.
