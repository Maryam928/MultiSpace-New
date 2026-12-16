# MultiSpace: end-to-end test plan (isolated local environment)

- **Scope:** the real frontend and the real database logic, run against the isolated local stack (see `local-test-environment.md`).
- **Data:** fictional only (see `test-accounts-and-fixtures.md`).
- **Rules followed:**
  - No test was weakened to pass.
  - A test that cannot run is reported as **BLOCKED** with its reason, never as PASS.
  - Audit findings are **not assumed fixed**: each one has a test that asserts the *expected* (correct) behaviour. It therefore FAILS while the finding is still present.

**"How it is exercised" values:**
- **UI**: real app in Microsoft Edge (Playwright) + real local Supabase.
- **API**: supabase-js signed in as the fictional user, with the local publishable key, against the real local RLS, triggers and RPCs. This is exactly what the browser does, without the clicks.
- **SQL**: a repository `supabase/tests/*.sql` file, run on the local test database.
- **Server code**: Edge-Function code run in Node against the local database.
- **Simulated**: a provider answer served by the test.

## 1. Isolation (must pass before anything else counts)

| ID | Scenario | Expected | How |
|---|---|---|---|
| ISO-01 | Owner signs in and loads the Dashboard | The only Supabase host contacted is `127.0.0.1:55321` | UI (request log) |
| ISO-02 | Inspect the code served to the browser | Contains the local URL; no `*.supabase.co` project URL | UI |
| ISO-03 (neg) | Feed the guards a hosted URL, the old 54321 stack, and `link` / `db push` / `--linked` / `--db-url` | All refused | safety layer |
| (all UI tests) | Any request to another host | Blocked; a `*.supabase.co` request fails the test | fixture |

## 2. Sign-in, navigation, forms

| ID | Scenario | Expected | How |
|---|---|---|---|
| AUTH-01 (neg) | Wrong password | Error shown; stays on /login | UI |
| AUTH-02 (neg) | Empty fields, malformed e-mail | Field messages shown; no request | UI |
| AUTH-03 (neg) | Signed-out visitor opens /app/tasks | Redirected to /login | UI |
| AUTH-04 | Valid sign-in | Dashboard greets "Nour" | UI |
| NAV-01 | Open 13 main pages | Each renders; no page crash | UI |
| NAV-02 (neg) | Viewer opens another person's Space by URL | Nothing of that Space is shown | UI |

## 3. Tasks: CRUD, assignment, personal status, metrics

| ID | Scenario | Expected | How |
|---|---|---|---|
| TASK-01 | Create in a Space → reload → delete to Trash → restore → reload | Present, gone, back, persisted | UI |
| TASK-02 (neg) | Submit a task with no title | Not created (database count unchanged) | UI |
| TASK-03 (neg) | Viewer on the shared Space's tasks | No enabled "Add task" | UI |
| PERM-01 (neg) | Viewer inserts a task | Refused | API |
| PERM-02 | Editor creates a task | Allowed; the Owner sees it | API |
| PERM-03 (neg) | Viewer edits the Owner's task | 0 rows changed; row identical | API |
| PERM-04 (neg) | Non-member reads the shared Space (Space, tasks, files, notes, members, storage) | All empty | API |
| ASSIGN-01 | Two assignees; Owner done, Editor not | Personal rows differ; shared task not done | API |
| ASSIGN-02 (neg) | Viewer assigns work | Refused | API |
| **SEC-08** (neg) | Editor moves the Owner's task into the Editor's own Space | Refused; the task stays (the audit marked product intent as unknown) | API |
| **E2E-09** | The task "Prepare lab report" on the global board vs the Space board, same person | Same column | UI |
| **E2E-08** | Open and done counts on the Dashboard, Tasks, Spaces and Resources pages | One number for each | UI |

## 4. Scheduling, events, Focus

| ID | Scenario | Expected | How |
|---|---|---|---|
| FOCUS-01 | Owner starts a timer on "Study chapter 4" → signs out → Editor signs in | Timer cleared on sign-out; Editor sees a fresh 25:00 timer; nothing saved for the Editor or on the Owner's task | UI + DB check |
| FOCUS-02 (neg) | Owner's running state re-injected into storage while the Editor is signed in | Not adopted, nothing saved | UI + DB check |
| FOCUS-03 (neg) | Editor saves a focus row as the Owner, or on the Owner's private task | Refused (owner guard) | API |
| SEC-02 (neg) | Owner, then Editor, open Smart Scheduling in the same browser | Availability is stored per account; no legacy shared key; the Owner's copy is untouched | UI |
| **E2E-14** | "Daily goal" on the Dashboard vs the Focus page | Same meaning and same progress | UI |
| SQL | `important_event_preparation`, `planning_availability`, `task_dependencies_pinned_blocks`, `smart_scheduling_journeys_rls`, `focus_session_owner_guard` | Pass | SQL |

## 5. Files, folders, Trash

| ID | Scenario | Expected | How |
|---|---|---|---|
| FILE-01 | Upload into a Space → reload | Listed; stored under `<uploader>/<space>/` | UI + DB check |
| FILE-02 | New folder → reload | Persisted | UI |
| FILE-03 (neg) | Viewer on the shared Space's files | No upload control | UI |
| FILE-04 | Owner's trashed file | Not in the list; shown in Trash | UI |
| SEC-01 (neg) | Editor moves the Owner's file, or sets themself as uploader | Refused with the guard messages; row unchanged | API |
| SEC-01b | Editor (the uploader) moves their own file to their own Space | Allowed | API |
| TRASH-01 | Trash rows are private | Another user reads none | API |
| SQL | `files_move_owner_guard` (+ `.verify`), `space_files_storage`, `file_folders`, `personal_trash` | Pass | SQL |

## 6. Sharing, Spaces, Isolate, Suspend, invites

| ID | Scenario | Expected | How |
|---|---|---|---|
| SUSP-01 (neg) | Owner adds a task to a Suspended Space | Refused (frozen) | API |
| SUSP-02 (neg) | Editor suspends the shared Space | Refused | API |
| ISOL-01 | Isolate is personal | Only the Owner's preference row; others can't read it | API |
| SHARE-01 | Share Only recipient | Has an own copy with the published task; reads nothing of the source | API |
| INV-01 | Pending invite | Visible to the invitee; grants nothing yet | API |
| INV-UI-01 | Invitee opens Notifications | Invite to "Nour Private" shown | UI |
| SQL | `share_only`, `direct_space_sharing`, `space_roles_readonly`, `space_suspension_*`, `space_user_preferences`, `invite_suggestions`, `workspaces_rls` | Pass | SQL |

## 7. Account switching and stale async

| ID | Scenario | Expected | How |
|---|---|---|---|
| **SEC-03** (neg) | The Owner's Spaces response is **held**; Owner signs out; Editor signs in; response released | The Editor never sees the Owner's Spaces | UI + held response |
| **E2E-03** (neg) | The Owner's Gmail feed response is **held**; Owner signs out; Editor signs in; response released | The Owner's mail marker never appears for the Editor; the Editor's own feed is requested | UI + **simulated** provider |
| SWITCH-01 | Owner → sign out → Editor | Dashboard shows only the Editor's data | UI |

## 8. Chat and notifications

| ID | Scenario | Expected | How |
|---|---|---|---|
| CHAT-01 (neg) | Members read; an outsider reads or posts | Members: 2 messages; outsider: none, and posting is refused | API |
| CHAT-UI-01 | Editor opens the conversation and replies | The message shows and is stored | UI + DB check |
| NOTIF-01 (neg) | App notifications of another user | Not readable | API |
| APPS-01 | Editor's Connected-App notifications | Own (simulated) feed only | UI + simulated |
| SQL | `chat_foundation_rls`, `related_profiles_rpc`, `profiles_rls` | Pass | SQL |

## 9. Dashboard, Journey, MIA

| ID | Scenario | Expected | How |
|---|---|---|---|
| **E2E-12** | One Dashboard reload | No resource requested twice | UI (request log) |
| **E2E-10** | Journey with 1 of 3 milestones Completed (no linked tasks) | Overall progress > 0% | UI |
| JOURNEY-02 | Upload a check-in photo at the path the app uses (`<uid>/journey/…`) and sign it | Allowed | API (Storage) |
| **MIA-01** (neg) | MIA "All spaces" context for the Owner | Isolated and Suspended Spaces are left out | Server code (real `loadAllSpaces` + `context.ts`) |
| MIA-02 | MIA page opens | Renders | UI |
| MIA-03 | MIA answers | **BLOCKED**: needs Gemini or Edge Functions | — |
| SQL | `mia_*` files | Pass | SQL |

## 10. Arabic, RTL, dark mode, responsive

| ID | Scenario | Expected | How |
|---|---|---|---|
| UI-01 | Switch to Arabic | `dir=rtl`, `lang=ar`, Arabic text | UI |
| UI-02 | Dark mode → reload | Still dark | UI |
| UI-03-en / UI-03-ar | 375 px wide, 8 main pages | No sideways overflow | UI |

## 11. Not covered here (and why)

- **Real Gmail, GitHub or Drive data and OAuth flows:** need real provider accounts.
- **MIA generation:** Gemini only.
- **E-mail confirmation setting (E2E-07):** a hosted setting.
- **Production performance and the deployed bundle:** a different environment.
