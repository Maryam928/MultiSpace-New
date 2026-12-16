# MultiSpace local tests: fictional accounts and data

Everything below is **invented**. It exists only in the local test database (`127.0.0.1:55321`). No real user records or production data were imported.

- E-mail addresses use the reserved `.test` domain (RFC 2606), so they can never reach a real mailbox.
- Source of truth: `local-test/fixtures/fixtures.mjs`.
- The loader is `local-test/fixtures/seed.mjs`. It signs in **as each fictional user** and creates data the way the app does, so the real RLS, triggers and RPCs run.
- Generated IDs are written to `local-test/.work/fixture-ids.json` (git-ignored).

## Accounts

All accounts share one local-only test password, kept in `fixtures.mjs` (`TEST_PASSWORD`). It works only on the local test stack.

| Key | Display name | E-mail | Role in the shared Space "Lab Shared" |
|---|---|---|---|
| owner | Nour Owner | nour.owner@multispace.test | **Owner** |
| editor | Omar Editor | omar.editor@multispace.test | **Editor** (joined through the real invite flow) |
| viewer | Lina Viewer | lina.viewer@multispace.test | **Viewer** (joined through the real invite flow) |
| outsider | Sami Outsider | sami.outsider@multispace.test | **Non-member** (has a pending invite to "Nour Private") |
| share | Hana ShareOnly | hana.share@multispace.test | **Share Only** recipient of "Course Source" |

## Spaces

| Space | Owner | Special state |
|---|---|---|
| Lab Shared (work) | Nour | Shared: Omar = Editor, Lina = Viewer |
| Nour Private (study) | Nour | Private; Sami has a pending Viewer invite |
| Nour Isolated (personal) | Nour | **Isolated** by Nour (personal setting) |
| Nour Suspended (custom) | Nour | **Suspended** (frozen for everyone) |
| Course Source (study) | Nour | **Share Only** source. Release 1 publishes one task and one note. |
| Hana's copy of Course Source | Hana | Created by accepting the Share Only invite |
| Omar Private (work) | Omar | Private |
| Sami Space (work) | Sami | Private |

## Tasks

Due dates are relative to the day the data is loaded.

| ID | Space | Title | Priority | Due | Status / assignees |
|---|---|---|---|---|---|
| t1 | Lab Shared | Prepare lab report | P1 | +2 days | Assignees **Nour + Omar**. Nour marked her part **done**; Omar has not. |
| t2 | Lab Shared | Review dataset | P2 | +4 days | Assignee **Omar** |
| t3 | Lab Shared | Order lab supplies | P3 | **−1 day (overdue)** | to do |
| t4 | Lab Shared | Write weekly summary | P3 | today | done |
| t5 | Nour Private | Study chapter 4 | P2 | +3 days | to do (linked to Journey and to a focus session) |
| t6 | Nour Private | Practice quiz | P4 | −3 days | done |
| t7 | Nour Private | Dropped reading list | P5 | +5 days | **cancelled** |
| t8 | Nour Isolated | Isolated secret task | P2 | +1 day | to do |
| t9 | Nour Suspended | Suspended plan task | P3 | +2 days | to do |
| t10 | Course Source | Read course intro | P3 | +6 days | to do (published to Share Only) |
| t11 | Omar Private | Omar private task | P2 | +2 days | to do |
| t12 | Sami Space | Sami private task | P2 | +2 days | to do |

## Important events and deadlines

| Event | Owner | Space | When | Preparation |
|---|---|---|---|---|
| Lab demo | Nour | Lab Shared | tomorrow 10:00, 60 min | linked prep task t1 |
| Dentist appointment | Nour | none (personal) | in 2 days, 15:00, 45 min | — |

## Focus sessions

| Who | Linked task | When | Minutes | Ended |
|---|---|---|---|---|
| Nour | t5 Study chapter 4 | yesterday | 25 | completed |
| Nour | **none (not linked)** | today | 15 | completed |
| Omar | t1 Prepare lab report | today | 20 | stopped |

## Files, folders, Trash

All files are real Storage uploads, at `<uploader id>/<space id>/<time>-<name>`.

| File | Uploader | Space | Folder | Notes |
|---|---|---|---|---|
| lab-notes.txt | Nour | Lab Shared | — | used by SEC-01 (Editor tries to move it) |
| report.txt | Nour | Lab Shared | **Reports** | |
| omar-data.csv | Omar | Lab Shared | — | used by SEC-01b (uploader moves own file) |
| old-draft.txt | Nour | Nour Private | — | **In Nour's Trash** |

## Contacts, chat, invites, notes

- **Contacts:** Nour ↔ Omar accepted. Sami → Nour request **pending**.
- **Conversation:** Nour ↔ Omar, with 2 messages.
- **Invites:** Sami → "Nour Private" (Viewer, pending). Omar and Lina accepted theirs. Hana accepted the Share Only invite.
- **Space notes:** "Lab rules" (Lab Shared) and "Syllabus" (Course Source, published).

## Journey

"Thesis journey" (Nour, Nour Private) has 3 milestones:

1. **Pick a topic**: **Completed**, no linked tasks. This is the E2E-10 scenario.
2. Literature: in progress, linked to t5.
3. First draft: not started.

## Connected Apps (simulated)

- `connected_accounts`: Gmail is "active" for **Nour** and **Omar**. These are the rows the OAuth callback would write. No tokens exist.
- `connected_apps`: a Gmail link in "Lab Shared".
- Feed content is **served by the browser test**, not by Google:
  - Nour's inbox contains the marker `OWNER-PRIVATE-MAIL-7F3A`;
  - Omar's contains `EDITOR-MAIL-91C2`.
  - A test fails if one account's marker appears for the other.

## Resetting

`npm run lt -- reset` drops the **local** database, re-applies every migration and reloads this data. `npm run lt -- test` does this automatically before each run.
