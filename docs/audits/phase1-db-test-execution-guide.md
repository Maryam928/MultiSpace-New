# Phase 1: remaining database tests, inspection and execution guide (DEV only)

Prepared 2026-12-16, after the SEC-01 migration (`20261231190000_files_move_owner_guard.sql`) was applied on DEV.

**What this document is based on:** each of the four files was read in full. Nothing was executed by the auditor; no SQL, migration, data or test file was changed. **No test below is marked passed: results come only from the owner's runs.**

## Evidence levels (used in the Phase 1 report)

| Level | Meaning |
|---|---|
| Code-level tests | `npm test` (Node, mocked or pure logic). Run by the auditor. |
| SQL static inspection | The auditor reading SQL/migrations. No database involved. |
| Actual DEV database tests | `.sql` files run by the owner in the DEV SQL Editor. Only these prove database behaviour. |
| Authenticated browser verification | The app used while signed in on DEV. |

## Checks common to all four scripts

**No action outside the database.** No migration uses `pg_net`, `http`, `dblink`, `pg_notify` or Edge-function webhooks. The only trigger on `auth.users` (`on_auth_user_created`) writes the profile row inside the database. So everything a script does lives in one transaction and is undone by its rollback.

**Uncommitted changes are never broadcast.** Realtime only sees committed changes, so rolled-back rows are never sent to any client.

**Storage rows only, never files.** The scripts insert, rename or delete **rows** in `storage.objects`. They never call the Storage API, so no real file is created or deleted in the bucket. Every such row uses a random test user id as its folder, so a real object cannot match.

**Test data is isolated.** All users, Spaces, files and memberships are new rows with random ids (`gen_random_uuid()`) and `@test.invalid` emails. No script reads, updates or deletes a pre-existing row on purpose.

**What a failed check could touch:**
- If a policy is broken, a statement run as a fake user could reach real rows. Those statements filter by the test ids, with one exception (personal_trash, line 204; see below).
- Any such change is still inside the rolled-back transaction.

**DEV load:** short row locks only. Running during heavy use of DEV is harmless but not ideal.

## Read-only prerequisite check (run first)

Paste this into the DEV SQL Editor and run it. It is `SELECT` only.

```sql
select 'pgtap installed (needed by file_folders only)' as check_name,
       exists (select 1 from pg_extension where extname = 'pgtap') as ok
union all
select 'space-files bucket exists',
       exists (select 1 from storage.buckets where id = 'space-files')
union all
select 'files.priority is nullable (20261231170000 applied)',
       (select is_nullable = 'YES' from information_schema.columns
        where table_schema = 'public' and table_name = 'files' and column_name = 'priority')
union all
select 'SEC-01 guard active (trigger watches user_id)',
       exists (select 1 from pg_trigger
               where tgrelid = 'public.files'::regclass and tgname = 'trg_files_validate_storage_path'
                 and pg_get_triggerdef(oid) like '%storage_path, workspace_id, user_id%')
union all
select 'Share Only installed',
       exists (select 1 from pg_proc where proname = 'share_publish')
union all
select 'Personal Trash installed',
       exists (select 1 from pg_proc where proname = 'purge_entity')
union all
select 'no share-only object queued for cleanup (share_only D2c counts all rows)',
       not exists (select 1 from public.storage_cleanup_jobs where object_path like 'share-only/%');
```

---

## 1. `supabase/tests/personal_trash.test.sql`

| Item | Finding |
|---|---|
| **Tests** | Personal Trash: hiding is per user; a viewer can't hide for others, hide a Space they're not in, purge, or purge with forget-memory; an Editor can purge a shared file and task; purging removes everyone's hidden rows; a file purge queues a storage cleanup job; the server checks whether the object is gone; jobs are handed to the uploader after a Space deletion; an orphan becomes `needs_admin`; a former member keeps their own hidden rows but can't add new ones. |
| **Objects** | **Tables:** `auth.users`, `workspaces`, `workspace_members`, `tasks`, `files`, `user_hidden_items`, `storage_cleanup_jobs`, `storage.objects`. **Functions:** `purge_entity`, `complete_storage_cleanup_job`, `retry_storage_cleanup_job`. **Triggers:** files delete → cleanup outbox; hidden-item cleanup; member-removal snapshot. **RLS** on all of the above. |
| **Writes** | INSERT on test users, Spaces, members, tasks, files, hidden items, cleanup jobs and `storage.objects` rows. UPDATE renames one test `storage.objects` row. DELETE removes a test membership and purges test task, file and Space rows. |
| **Transaction** | A single `DO` block that **always** ends with `raise exception`, so the whole block is rolled back, success or failure. It collects every failure and reports them together at the end. |
| **Real data risk** | None by design. Line 204 (viewer, `retry_storage_cleanup_job(select id … limit 1)`) is the only statement not filtered by a test id. RLS should give it no row, so it fails and is ignored. If RLS were broken it could retry one real job, and that is rolled back too. |
| **Prerequisites** | Migrations `20261211120000`, `20261211130000`, `20261225130000`; the memory migration (`20261212130000`); the `space-files` bucket. No existing users needed. |
| **Schema compatibility** | Yes. It inserts `files.priority = 2`, so it works whether or not `20261231170000` is applied. |
| **SEC-01 guard conflict** | None. It never changes `files.workspace_id` or `user_id`. File inserts run as postgres, with paths in the uploader's folder. |
| **Roles covered** | Viewer, Editor, Owner, Outsider, former member. Not Share Only. |
| **Success output** | `ERROR: P0001: ALL PERSONAL TRASH TESTS PASSED (rolled back, nothing saved)` |
| **Failure output** | `ERROR: P0001: PERSONAL TRASH TESTS FAILED: [..] [..]`, one bracket per failed check. Any other error (a missing function, a constraint name) means the schema is not what the test expects. |
| **Classification** | **SAFE TO RUN ON DEV** |

## 2. `supabase/tests/share_only.test.sql`

| Item | Finding |
|---|---|
| **Tests** | **Publishing:** releases, missing copy, "nothing new", publication-folder write rights. **Invitations:** viewer and share-only invites; accept, decline, accept twice, resend, revoke. **Copies:** independent copies for A and B; isolation of A ↔ B ↔ owner; a forged storage path; a recipient can't publish or apply to another copy. **Release 2:** notifications, reject, conflict review, apply, idempotency. **Release 3:** removals; an invalid choice applies nothing. **Owner view:** distribution status without content. **Editor in a copy:** sees no source details. **Deletion:** deleting the source, deleting a copy, deleting an invite. |
| **Objects** | **Tables:** `auth.users`, `workspaces`, `workspace_members`, `workspace_invites`, `file_folders`, `files`, `space_notes`, `tasks`, `task_dependencies`, `task_assignees`, `share_*` (publications, resources, releases, instances, instance_updates), `app_notifications`, `storage_cleanup_jobs`, `storage.objects`. **Functions:** `invite_to_workspace`, `respond_to_invite`, `revoke_invite`, `share_publish_overview`, `share_ensure_publication`, `share_can_write_object`, `share_publish`, `share_review_update`, `share_apply_update`, `share_reject_update`, `share_list_distribution`, `share_instance_overview`. **Triggers:** `files_validate_storage_path` (SEC-01), `files_validate_folder`, assignee and cleanup triggers. |
| **Writes** | INSERT, UPDATE and DELETE across the tables above: test Spaces and copies, invites, notifications, test `storage.objects` rows. |
| **Transaction** | A single `DO` block. It **stops at the first failure** (`FAIL xx: …`) and always ends with an exception, so everything is rolled back. |
| **Real data risk** | None by design. All counts are filtered by test ids, except **D2c (line 375)**, which counts **all** `storage_cleanup_jobs` with `share-only/` paths. That is a read only. If DEV already holds such a row (the prerequisite check shows it), D2c fails falsely; nothing is changed. |
| **Prerequisites** | `20261231120000_share_only_distribution.sql` and everything before it; the `space-files` bucket. If sign-up seeds starter Spaces, the test accounts for that (`base_a`, `base_c`). |
| **Schema compatibility** | Yes. It inserts `priority = 2`. |
| **SEC-01 guard conflict** | Checked case by case. **Line 245:** the owner changes `storage_path` to a path in the owner's own folder, with the same Space and same uploader, so the guard allows it. **Copies and apply-update:** done by `SECURITY DEFINER` functions; the guard skips non-end-user roles, and `share-only/` paths keep their own check. **B8a (line 221):** a forged path on insert is still refused ("own folder"). **No conflict expected.** |
| **Roles covered** | Owner, Viewer, Share Only recipients (accept and decline), Editor inside a recipient's copy, non-member (the owner reading a copy). |
| **Success output** | `ERROR: P0001: ALL SHARE ONLY TESTS PASSED (rolled back, nothing saved)` |
| **Failure output** | `ERROR: P0001: FAIL <code>: <reason>`. Only the first failure is shown. `FAIL B8a` or a message about "uploader"/"move" would point at the SEC-01 guard. `FAIL D2c` with pre-existing share-only jobs is a false failure. |
| **Classification** | **SAFE TO RUN ON DEV** (note the D2c false-failure case) |

## 3. `supabase/tests/space_files_storage.test.sql`

| Item | Finding |
|---|---|
| **Tests** | The `space-files` storage policies. **Stranger:** can't see, overwrite, upload into or delete another user's folder, and can upload to their own. **Member:** sees only the shared Space file (not the avatar or vault), and can't delete the owner's avatar or file. **Owner:** sees and updates all 3 own objects, and deletes their own avatar. **Anonymous:** sees nothing. |
| **Objects** | **Tables:** `auth.users`, `workspaces`, `workspace_members`, `files`, `storage.objects`. **Policies:** storage.objects select/insert/update/delete, including "Members can read shared space files". `storage.allow_delete_query` is set the same way the Storage API sets it. |
| **Writes** | INSERT of test users, Spaces, a membership, files, and `storage.objects` rows. UPDATE of `storage.objects.metadata` on test rows. DELETE of `storage.objects` rows only under test-user folders. |
| **Transaction** | A single `DO` block; it collects failures and always ends with an exception, so it is rolled back. `allow_delete_query` is set with `is_local = true` (this transaction only) and switched back off after each use. |
| **Real data risk** | None. Every storage read, update and delete is filtered by `name like <test uid>/%`. The delete removes database rows only; no file in the bucket is touched. |
| **Prerequisites** | Migrations `20261124120000`, `20261129140000`, `20261221120000`, `20261224120000`; the `space-files` bucket. |
| **Schema compatibility** | Yes (`priority = 2`). **Note:** the member is inserted without a role, so it gets the default `'member'`, which counts as read-only. That is intended: it is the read-only member case. |
| **SEC-01 guard conflict** | None. There are no `files` updates; the inserts run as postgres with own-folder paths. |
| **Roles covered** | Owner, read-only member, stranger, anonymous. **Not** Viewer/Editor by name, and not Share Only (the share_only test covers those paths). |
| **Success output** | `ERROR: P0001: ALL SPACE-FILES STORAGE TESTS PASSED (rolled back, nothing saved)` |
| **Failure output** | `ERROR: P0001: SPACE-FILES STORAGE TESTS FAILED: [..]`, with a bracket per failed check. |
| **Classification** | **SAFE TO RUN ON DEV** |

## 4. `supabase/tests/file_folders.test.sql`

| Item | Finding |
|---|---|
| **Tests** | **Folder integrity:** a file can't go into another Space's folder; no folder cycles; no sub-folder under another Space's folder; sibling names are unique ignoring case and spaces. **Stranger:** can't see, create, rename or delete. **Editor member:** sees the folders, creates and renames their own, can't rename the owner's. **Owner:** renames a member's folder and moves their own file between folders; deleting a folder moves its files to the main list and removes sub-folders. **Anonymous:** refused. |
| **Objects** | **Tables:** `auth.users`, `workspaces`, `workspace_members`, `file_folders`, `files`, a temporary table. **Triggers:** folder validation and cycle checks, `files_validate_folder`. **RLS** on folders and files. **pgTAP:** `plan`, `throws_ok`, `is`, `finish`. |
| **Writes** | It creates a **temporary** table (`on commit drop`) and grants it to `authenticated`. Inserts, updates and deletes touch test rows only. |
| **Transaction** | An explicit `begin; … rollback;` script, **not** a `DO` block. A failed assertion does **not** stop it: pgTAP records it and carries on, and the final `rollback` undoes everything. |
| **Real data risk** | None. All statements are filtered by test ids. The temporary table and its grant disappear with the transaction. |
| **Prerequisites** | **(a) pgTAP must be installed.** No migration installs it. Without it the script fails at `select plan(17)` ("function plan(integer) does not exist"). Installing it changes the database's configuration, which is outside this task. **(b) `files.priority` must be nullable** (`20261231170000`), or must still have a default: line 40 inserts a file **without** `priority`. On a database where `priority` is still NOT NULL, it fails with 23502. **(c)** Migration `20261129150000_file_folders.sql`. |
| **Schema compatibility** | Depends on (a) and (b); the prerequisite check shows both. |
| **SEC-01 guard conflict** | None. It changes only `files.folder_id`, which the guard doesn't watch; `on delete set null` on folders doesn't touch the guarded columns. |
| **Roles covered** | Owner, Editor (member `m` has role `editor`), stranger, anonymous. Not Viewer or Share Only. |
| **Reading the result in the SQL Editor** | **Problem:** pgTAP reports each assertion as a separate result set ("ok 1 - …" / "not ok 3 - …"). As far as I know, the Supabase SQL Editor shows only the **last** statement's result, which here is `rollback` ("Success. No rows returned"), so passes and failures may not be visible at all. **This was not tested.** |
| **Success output** | Under `supabase test db` (pgTAP runner): `ok 1` … `ok 17`, with no "Looks like you failed". In the SQL Editor: probably only "Success. No rows returned", **which does not prove anything**. |
| **Failure output** | `not ok N - <description>` lines, plus `# Looks like you failed N tests of 17` from `finish()`. A hard error such as 42883 (pgTAP missing) or 23502 (priority) stops the script before any assertion. |
| **Classification** | **REQUIRES REVIEW.** It is safe in terms of data, but (a) it needs pgTAP, which would change the database's configuration, and (b) its result probably can't be read in the SQL Editor. |

**Safe alternatives for file_folders (needs your choice; nothing is done yet):**
1. **Preferred:** a separate new file (for example `supabase/tests/file_folders.editor.test.sql`, existing file left unchanged). It would make the same 17 checks in the `DO`-block style of the other tests: collect failures, always end with `raise exception`, print `ALL FILE FOLDERS TESTS PASSED`, and give `priority = 2`. It needs no pgTAP and has a readable result.
2. Run the existing file with `npx.cmd supabase test db` against a **local** Supabase stack (Docker). That needs no DEV change, but requires Docker.
3. Install pgTAP on DEV (`create extension pgtap`). This is a database configuration change, so only if you approve it, and the result-visibility problem remains.

---

## Execution order and what to do with each result

Run the **read-only prerequisite check** first. Then run each file on its own in a **new** SQL Editor tab on **DEV**, and send the exact message.

| # | File | Classification | Prerequisites (from the check) | Expected success message | Stop if it fails? |
|---|---|---|---|---|---|
| 1 | `personal_trash.test.sql` | SAFE TO RUN ON DEV | bucket, Personal Trash installed | `ALL PERSONAL TRASH TESTS PASSED (rolled back, nothing saved)` | **No.** Continue: it is independent of the SEC-01 change. Send the full failure list. |
| 2 | `share_only.test.sql` | SAFE TO RUN ON DEV | bucket, Share Only installed, no share-only cleanup rows | `ALL SHARE ONLY TESTS PASSED (rolled back, nothing saved)` | **Yes, if the FAIL code is B8a or mentions files/uploader/move** (a possible SEC-01 interaction). Otherwise continue and send it. |
| 3 | `space_files_storage.test.sql` | SAFE TO RUN ON DEV | bucket | `ALL SPACE-FILES STORAGE TESTS PASSED (rolled back, nothing saved)` | **Yes.** A failure here means storage access is not what it should be; don't go on until it's reviewed. |
| 4 | `file_folders.test.sql` | REQUIRES REVIEW | **pgTAP installed** and priority nullable | See section 4 (not readable in the Editor) | **Don't run it yet.** Choose one of the alternatives above first. |

Notes for all runs:
- The success message appears **as an error** (`ERROR: P0001`). That is deliberate: it forces the rollback.
- If the editor shows any other error code (42883 missing function, 42P01 missing table, 23502 not-null), the DEV schema differs from the migrations. Send it as is.
- The scripts save nothing, so re-running one is safe.
