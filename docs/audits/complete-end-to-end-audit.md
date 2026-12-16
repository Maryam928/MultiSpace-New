# MultiSpace: complete end-to-end quality audit

**Date:** 2026-12-16
**Mode:** audit only. No code, test file, migration, database setting or user data was changed. No SQL was executed.
**Builds on:** [full-application-audit-2026-12-15.md](full-application-audit-2026-12-15.md) (static, database-wide), [phase1-security-fix-report.md](phase1-security-fix-report.md) and [phase1-db-test-execution-guide.md](phase1-db-test-execution-guide.md). Findings that are already there are repeated here only with their **current** status.

## 0. How this audit was done, and its limits

| Evidence level | What it means here |
|---|---|
| **BROWSER** | Actually observed in the in-app browser, signed in as the owner's own account on `localhost:5174` (the current working tree), or signed out on the deployed site `maryam928.github.io/MultiSpace-New`. |
| **CODE** | Confirmed by reading the code, SQL, policies and triggers. |
| **EXEC** | `npm test` / `vite build` run locally. |
| **USER** | Reported by the owner; not independently checked. |
| **UNVERIFIED** | A risk that could not be reproduced here. |

### The finding that limited everything else (E2E-01)

**The deployed site and the local "DEV" setup use the same Supabase project, `cecthhuotfioljpwpmby`.**

- **Deployed bundle:** `assets/index-DhljD9HU.js` contains only that host.
- **Local dev server:** sends every request to it.

That means:
- there is no separate DEV database;
- the migrations applied "on DEV" (`20261231180000`, `20261231190000`) were applied to the database real users use;
- any write made while testing in the browser would change real data.

**Browser testing was therefore strictly read-only:** opening pages and reading them. No create, edit, delete, upload, invite, message, language switch (it writes `profiles.preferred_language`) or focus session was performed. Every write path is classified **NOT VERIFIED** below.

**No second account was available.** Two-account and account-switching scenarios are **NOT VERIFIED** in the browser. They are covered only by code review and unit-level simulations.

---

## 1. Honest release readiness assessment

**MultiSpace is not ready for real users yet.** Its core is in good shape:
- the pages open;
- no console errors appeared on any visited page;
- the mobile layout holds;
- the database authorization is careful and broad.

But four things block a responsible release:

1. **No separate environment (E2E-01).** Every test or migration touches the live database, so the release cannot be verified safely.
2. **The live site does not contain the fixes (E2E-02).** The cross-account focus timer bug and the availability leak are still live. 30 changed files are uncommitted and undeployed.
3. **Open account-isolation risks:**
   - E2E-03: Connected-Apps feeds can cross accounts during a switch.
   - E2E-07: invites may be accepted by an unconfirmed address.
   - SEC-01: the database fix is applied, but its test result has not been reported.
4. **Business numbers that disagree with each other (E2E-08, E2E-09, E2E-10, E2E-13, E2E-14).** Users see different task counts, statuses and progress for the same data on different pages.

Section 9 lists what remains, in order.

---

## 2. Findings (master table)

Severity: **Critical / High / Medium / Low**.

| ID | Feature | Severity | Status | Short description |
|---|---|---|---|---|
| E2E-01 | Environments | **High** | Confirmed (BROWSER) | Dev, tests and production share one Supabase project |
| E2E-02 | Release | **High** | Confirmed (BROWSER + git) | The deployed site lacks every uncommitted fix (focus ownership, SEC-02, SEC-03, P1 dashboard parts) |
| E2E-03 | Connected Apps / isolation | **High** | Confirmed (CODE), runtime UNVERIFIED | An app feed in flight for account A can be shown to account B |
| SEC-01 | Files / Storage | **High** | Fix applied (USER); test result **not reported** | An Editor moving another person's file out of a shared Space |
| E2E-07 | Invitations / Auth | **High** | UNVERIFIED | Invite acceptance trusts the JWT email; if hosted email confirmation is off, anyone can claim an invite |
| E2E-08 | Tasks / metrics | **Medium** | Confirmed (BROWSER + CODE) | Task counts differ on Tasks, Spaces, Resources, MIA and Dashboard |
| E2E-09 | Tasks / multi-assignee | **Medium** | Confirmed (BROWSER + CODE) | The same task is "To do" globally and "In progress" inside its Space |
| E2E-10 | Journey | **Medium** | Confirmed (BROWSER + CODE) | A milestone marked Completed contributes 0%; the journey shows "1 completed · 0% overall" |
| E2E-12 | Dashboard / performance | **Medium** | Confirmed (BROWSER) | 41 requests on one Dashboard load, with repeats (events ×5, links ×5, accounts ×4, notifications ×4, app-feed ×3) |
| STREAK-01 | Dashboard | **Medium** | Confirmed (CODE) | The streak is capped by the 60-day session window and 30-day auto-trash |
| E2E-14 | Dashboard / Focus | **Medium** | Confirmed (BROWSER) | "Daily goal 3" means 3 sessions on Focus and 3 tasks on the Dashboard |
| SEC-08 | Tasks / sharing | **Medium** | Confirmed (CODE) | An Editor can move the owner's task into the Editor's own Space |
| MIA-01 | MIA | **Medium** | Confirmed (CODE) | "All spaces" includes Isolated and Suspended Spaces |
| PERF-01 | Build | **Medium** | Confirmed (EXEC + BROWSER) | One 2.18 MB JavaScript bundle on the live site |
| PERF-02 | Spaces / Auth | **Medium** | Confirmed (CODE) | Full data reload on every token refresh |
| E2E-11 | Files / Resources | **Low** | Confirmed (BROWSER + CODE) | Two different "storage used" figures, and the 500 MB quota is display-only |
| E2E-17 | Hosting | **Low** | Confirmed (BROWSER) | Every deep link on GitHub Pages is served with HTTP 404 (the app still loads) |
| E2E-18 | Localization | **Low** | Confirmed (CODE) | Gendered or colloquial Arabic in Space-card tooltips and MIA errors; 48 masculine imperatives; English-only loaders |
| E2E-19 | UI text | **Low** | Confirmed (BROWSER) | "Eight palettes" above 15 palettes; "1 items" |
| E2E-20 | Auth | **Low** | UNVERIFIED | Password rule is 8 characters + letter + number in the UI only; server minimum unknown (local config: 6) |
| E2E-21 | Invitations | **Low** | Confirmed (CODE) | Invitations never expire |
| SEC-04 / SEC-05 / SEC-06 / SEC-07 | Isolation / errors / URLs | **Low** | Confirmed (CODE) | See the 12-15 audit; unchanged |
| FOCUS-02 / FOCUS-03 | Focus | **Low** | Confirmed (CODE) | Duplicate completion toast in two tabs; checkpoint table never cleaned |

---

## 3. Finding details

### E2E-01: dev, tests and production share one database (High, Confirmed)

| | |
|---|---|
| **Problem** | `localhost` and the GitHub Pages site use the same Supabase project. |
| **Why it matters** | Migrations described as "DEV" ran against live user data. Any test that writes changes real data. Two-account and destructive tests cannot be done safely. A bad migration has no buffer before reaching users. |
| **Reproduction** | (1) Open the deployed site; fetch `/MultiSpace-New/assets/index-DhljD9HU.js` and search for `.supabase.co`. (2) Open the local app signed in; list `performance.getEntriesByType('resource')` hosts. Both give `cecthhuotfioljpwpmby.supabase.co`. |
| **Expected** | A separate DEV (or staging) project for local runs, tests and migrations first. |
| **Actual** | One project. |
| **Files** | `.github/workflows/main.yml` (`secrets.VITE_SUPABASE_URL`), local `.env` (not read). |
| **Evidence** | Browser JavaScript output recorded during this audit (host lists above). |

### E2E-02: the live site does not contain the fixes (High, Confirmed)

| | |
|---|---|
| **Problem** | The deployed bundle was built at 2026-12-15 22:34, from commit `d56fffd` (22:33). 30 files are modified or untracked and not committed. |
| **Why it matters** | Real users still run the code with BUG-F1 (the focus timer can save under another account) and SEC-02 (planning hours copied between accounts). The database guards help only part of the way. |
| **Reproduction** | Fetch the deployed bundle and search for markers of the new code: `ownerUserId` is **absent**; `Focus session wasn't saved` is **absent**; `ms-planning-availability:` is **absent**. `git status --short` lists 30 entries. |
| **Expected** | Fixes are verified on a separate environment, committed, then deployed. |
| **Evidence** | Browser JavaScript output; `git log -1` = `d56fffd 2026-12-15 22:33:14`. |

### E2E-03: Connected-App feed can cross accounts (High, Confirmed in code; runtime UNVERIFIED)

| | |
|---|---|
| **Problem** | `IntegrationsContext` keeps `inflight` (a ref holding pending feed requests, keyed by app) across sign-out and sign-in. `refreshFeed`, `reload` and `setFeeds` / `setNotifications` write without checking that the user is still the same. |
| **Why it matters** | Feeds are Gmail, GitHub and Drive content: private subjects, file names and repository activity. |
| **Reproduction (needs two accounts with the same app connected; not run)** | (1) A opens the Dashboard; the `app-feed` request for Gmail starts (a provider round-trip of seconds). (2) A signs out and B signs in within that window. (3) B's first `refreshFeed('gmail')` returns A's still-pending promise (`inflight.current.gmail`), whose result is A's feed. Separately, A's late `setFeeds` and `setNotifications` write into B's state. |
| **Expected** | Pending requests are dropped on a user change, and results are written only for the same user (as SEC-03 now does for Spaces). |
| **Files** | `src/contexts/IntegrationsContext.jsx:61` (`inflight`), `:63-75` (`reload`), `:77-98` (`refreshFeed`), `:101-119`. |
| **Evidence** | Code trace. The Dashboard load in the browser made 3 `functions/v1/app-feed` calls, so the window exists in practice. |

### SEC-01: Editor moving another person's file (High → expected fixed; status UNVERIFIED)

- The owner reported that migration `20261231190000` was applied.
- The exact output of `files_move_owner_guard.test.sql` and of `files_move_owner_guard.verify.sql` has **not been provided**, so the fix is **not marked verified**.
- Not tested in the browser: it would need a second account and a write.

### E2E-07: invitation acceptance depends on email confirmation (High, UNVERIFIED)

| | |
|---|---|
| **Problem** | `respond_to_invite` checks `lower(invite.email) = auth.jwt()->>'email'` for email-addressed invites. That proves ownership of the address only if email confirmation is enforced. The repository's `supabase/config.jsonc` has `enable_confirmations: false` (local settings). The hosted setting was not visible. |
| **Why it matters** | If the hosted project also allows unconfirmed sign-ups, anyone who knows or guesses an invited address can register with it and join the Space, including Share Only copies. |
| **Reproduction (not run; needs a write)** | Invite `x@example.com`, register `x@example.com` without confirming, and accept from the inbox. |
| **Expected** | Accepting requires a confirmed email. |
| **Files** | `supabase/migrations/20261231120000_share_only_distribution.sql:1202-1235` (`respond_to_invite`), `supabase/config.jsonc:261,308`. |
| **To verify** | Supabase Dashboard → Authentication → Sign In / Providers → Email → "Confirm email" must be ON. |

### E2E-08: task counts disagree between pages (Medium, Confirmed)

**Observed in the browser, owner account, same data, same minute:**

| Page | Open / pending | Done | Total |
|---|---|---|---|
| Tasks (global board) | 3 | 4 | 7 |
| Dashboard | 3 open (1 overdue) | 4 | — |
| MIA (all spaces) | 3 | 4 "this week" | — |
| Spaces page | 3 | **5** | — |
| Resources | **4** | **5** | **9** |

**Root cause:**
- Resources counts the raw context `tasks`: every task in every Space, including tasks assigned only to others, using the shared status (`resources.service.js:193-206`).
- The Spaces page applies `personalTaskView` only when `my_role === 'editor'` (`MySpacesPage.jsx:102-110`).
- Tasks, Dashboard and MIA use the personal view.

**Expected:** one definition of "my tasks" (or clearly labelled "all tasks in my Spaces"), applied everywhere.

### E2E-09: the same task shows a different status in two places (Medium, Confirmed)

- The task "graphics sec3" (2 assignees, 1 done) appears in **To do** on `/app/tasks`.
- It appears in **In progress** on `/app/w/<Study>/tasks` and on the Space overview.

**Cause:** `TasksPage.jsx:164`. Scoped views show the shared status; the global view shows the caller's personal status. Neither view labels which status it shows.

**Expected:** the same status for the same person, or an explicit "your status / team status".

### E2E-10: Journey progress ignores completed milestones (Medium, Confirmed)

**On Journey "web":**
- Header: "1 completed · 1 in progress · 2 upcoming · **0% OVERALL**".
- Milestone "HTML": "Completed · Dec 14 … **No linked tasks · 0% · Journey contribution 0.0 / 25.0%**".

**Cause:** `journeyProgress.js:26-44` derives progress only from linked tasks; `milestone.status` is never used. A completed milestone whose tasks were later unlinked, trashed (auto-trash after 30 days) or deleted drops to 0%.

**Expected:** a completed milestone counts its full share, or completing requires tasks and keeps them.

### E2E-12: duplicate requests on the Dashboard (Medium, Confirmed)

| | |
|---|---|
| **Evidence** | One fresh load of `/app`: **41** Supabase requests. They include `important_events` ×5, `important_event_tasks` ×5, `planning_pinned_blocks` ×3, `connected_accounts` ×4, `app_notifications` ×4, `functions/v1/app-feed` ×3 (each call reaches Google or GitHub). |
| **Cause** | The agenda effect re-runs as `realTasks` changes (PERF-03). Integrations and notifications load from several components. |
| **Impact** | Slower first paint, more Edge-function and provider quota use. |

### E2E-14: one goal number, two meanings (Medium, Confirmed)

- The Focus page shows "Daily goal **3 sessions**".
- The Dashboard shows "Today's goal **0/3**", counting **completed tasks**.
- Both read the same stored number (GOAL-01; the product decision is still open).

### E2E-11: storage figures (Low, Confirmed)

- The Files page shows "5.2 MB of 500 MB used".
- Resources shows "17 MB … 483 MB remaining (3.3% of quota)", because it includes the 11 MB Code Vault archive.
- `STORAGE_QUOTA_BYTES` (`src/lib/constants.js:11`) is display-only. Nothing in the client, storage policies or migrations enforces it, so users are told about a quota that does not exist.

### E2E-17: deep links return HTTP 404 (Low, Confirmed)

- `https://maryam928.github.io/MultiSpace-New/app/tasks`, `/register` and `/forgot-password` are each served with **status 404** (the GitHub Pages SPA fallback). The app then renders.
- Link previews, uptime checks and some mail clients treat these links (including password-reset links) as broken.

### E2E-18 / E2E-19: text (Low, Confirmed)

**Arabic that addresses the user as male, or is colloquial:**
- Space-card tooltips (`WorkspaceCard.jsx:70,85,240`: "خلّصها", "تبدأها", "تخلّص").
- The MIA quota error (`i18n.js:2303`, "جرّب تاني بكرة").
- 48 masculine imperatives elsewhere (I18N-01).

**English-only text:**
- loaders: "Restoring your session…", "Loading your profile…", "Loading…" (I18N-02).

**Other wording:**
- Settings says "Eight palettes" and shows 15.
- Smart Scheduling shows "1 items".

**Not checked:** the Arabic / RTL layout was **not** inspected visually, because switching language writes to the profile.

### E2E-20, E2E-21

- **E2E-20:** the register page enforces 8+ characters, a letter and a number in the browser only. The server minimum on the hosted project is unknown (the local config says 6).
- **E2E-21:** `workspace_invites` has no expiry column or check in any migration. A pending invite stays valid until it is revoked.

---

## 4. Features that passed actual (browser) testing: read-only

**Setup:** owner account, local current code, desktop width. Each page opened, rendered real content, and showed **no new console error**.

| Page | Observed |
|---|---|
| Dashboard `/app` | Greeting, 6 stat cards, Spaces, agenda. Also at **375 px** (mobile): no horizontal overflow, bottom navigation shown. |
| Spaces `/app/spaces` | 8 Spaces, filters by type, status chips, health. |
| Tasks `/app/tasks` | Board with columns and filters; also at 375 px with no overflow. |
| Journey | Journey, milestones, progress (see E2E-10). |
| Focus | Timer, sessions, goal, task picker. |
| Files | Folders by Space, filters, storage. |
| Code Vault | Project and version list. |
| MIA | Space picker, summary, suggested prompts. No message was sent. |
| Chat and Contacts | Conversation list, contacts, requests. |
| Connected Apps | 13 connected apps across 5 Spaces; GitHub shows "Reconnect". |
| Resources | Metrics and storage per Space. |
| Settings | Tabs and theme library. |
| Space pages | Overview, Tasks, Notes (empty state), Deadlines (overdue / upcoming), Smart Scheduling (week plan, "needs attention"). |
| Deployed site, signed out | `/login`, `/register` (password rules shown), `/forgot-password` render. A protected deep link redirects to `/login`. |
| Phase 1 (one account only) | The device copy of availability is per account; the legacy key was removed. |

**"Passed" here means the page opens and displays data correctly read-only.** Saving, editing and deleting were **not** exercised.

## 5. Features inspected in code only

- **Task create / edit / complete / delete / assign:** validation (title 1–200 characters, priority 1–5, minutes ≥ 0, required deadline), the multi-assignee personal-status triggers, and the auto-trash after 30 days.
- **Scheduling engine:** priorities, deadlines, availability, important events and preparation links (covered by 4 test files).
- **Focus Timer:**
  - owner binding, live-session checks and the sign-out save (local code);
  - owner-guarded RPCs (database; USER says applied);
  - multi-tab sync.
- **Trash / restore / purge / storage cleanup outbox; Share Only publish, accept and update; Viewer / Editor / Owner policies.**
- **Chat:** realtime filtered by RLS, duplicate-send recovery, contact search limits.
- **Connected Apps:** encrypted tokens, OAuth state and redirect checks, admin client scoped to the caller.
- **MIA:** Space access read as the user, rate limits, no write tools, attachments read with the user client.
- **Account switching:**
  - SEC-03 guard in `WorkspaceContext` and the Trash cache;
  - `ChatNotificationsContext` guards;
  - `IntegrationsContext` **does not** (E2E-03).

## 6. Features that could not be tested, and why

| Area | Reason |
|---|---|
| Every write path (create / edit / delete tasks, files, folders, notes, events, Spaces; uploads; Trash and restore; invitations; chat send; Share Only publish; MIA messages; connecting apps; Settings changes) | Only one database exists and it is production (E2E-01). Writing would change real data. |
| Two-account isolation, Viewer / Editor / Share Only, account switching with delayed responses | No second account, and no safe database to create one in. |
| Arabic / RTL layout and dark mode across pages | The language toggle writes `profiles.preferred_language`. Dark mode was not toggled, to keep the user's settings unchanged. |
| Refresh / persistence after edits | Requires edits. |
| Password reset and confirmation emails | Requires sending email from production. |
| Database behaviour | No SQL is run by the auditor. SEC-01 and the Trash, Share Only and storage SQL tests are awaiting the owner's results. |
| The live site while signed in | Not attempted. The auditor does not enter credentials. |

## 7. Missing test coverage

| Gap | Effect |
|---|---|
| No React component or integration tests | `WorkspaceContext`, `FocusContext`, `IntegrationsContext`, `DashboardPage` and `TasksPage` flows are untested. A crash in `FocusContext` was previously caught only in the browser. |
| No E2E suite (Playwright or similar) with two test accounts | Every finding in section 6 stays manual. |
| Database tests are manual and run against production (E2E-01) | No CI, no safe repeatable run. `file_folders.test.sql` needs pgTAP and has no readable result in the SQL Editor. |
| No tests for metric consistency across pages | E2E-08, E2E-09, E2E-14 went unnoticed. |
| No tests for journey progress with completed or empty milestones | E2E-10. |
| No tests for `IntegrationsContext` stale responses | E2E-03. |
| Services without tests | files, chat, contacts, invites, integrations, Code Vault, Share Only client, the MIA Edge function. |

**Local run, this audit:**
- `npm test`: **228 / 228 pass** (17 files).
- `vite build`: passes (chunk warning).

The pass proves the pure logic only.

## 8. Cross-feature and security / isolation summary

**Cross-feature (business logic):**
- "my tasks" is defined differently across pages (E2E-08);
- global status vs status inside a Space (E2E-09);
- Journey vs task lifecycle and auto-trash (E2E-10);
- streak vs auto-trash (STREAK-01);
- goal meaning (E2E-14);
- MIA vs Isolate / Suspend (MIA-01);
- storage vs Code Vault vs quota (E2E-11).

**Security / isolation:**

| Item | Status |
|---|---|
| E2E-01 environments | Open |
| E2E-02 fixes not deployed | Open |
| E2E-03 integration feeds cross accounts | Open |
| E2E-07 invite trusts email | Unverified |
| SEC-01 file move | Fix applied, result not reported |
| SEC-08 task move | Open |
| MIA-01 Isolate / Suspend in MIA | Open |
| SEC-02 / SEC-03 | Fixed locally, unit-tested; **not deployed** |
| SEC-04 / 05 / 06 / 07 | Open, low |

**Database (static, from 12-15):**
- all 102 `SECURITY DEFINER` functions set `search_path`;
- RLS is on every table;
- Share Only tables are reachable only through RPCs;
- the Edge functions verify the JWT before any admin use.

## 9. What must be done before release (prioritized)

1. **Create a separate DEV (or staging) Supabase project** with the same migrations and test accounts. Point local `.env` at it, and stop running tests and migrations on the live project (E2E-01).
2. **On that DEV project, run and record:**
   - `files_move_owner_guard.test.sql` and `.verify.sql` (SEC-01);
   - `personal_trash`, `share_only`, `space_files_storage`, and a readable `file_folders` (see the execution guide).
3. **Fix E2E-03** (Integrations stale or shared in-flight feeds), and confirm **E2E-07** ("Confirm email" ON in the hosted project).
4. **Commit, review and deploy the pending fixes** (focus ownership, SEC-02, SEC-03), and only after they pass on DEV (E2E-02). Then apply `20261231180000` / `20261231190000` to production deliberately; they are already there, so this step means confirming they are present.
5. **Two-account browser pass on DEV.** Owner / Editor / Viewer / Share Only / non-member reads and writes; account switch during a load; focus timer across sign-out; Trash and restore; file upload, download and move.
6. **Decide and unify the business definitions:**
   - "my tasks" and status (E2E-08, E2E-09);
   - Journey completion (E2E-10);
   - streak source (STREAK-01);
   - goal meaning (E2E-14);
   - Editor moving tasks (SEC-08);
   - MIA and Isolate (MIA-01).
7. **Reduce Dashboard requests and bundle size** (E2E-12, PERF-01, PERF-02).
8. **Polish:** Arabic gender-neutral text and RTL visual pass, English loaders, quota wording, invite expiry, error-message mapping (E2E-11, E2E-17..21, SEC-04..07, FOCUS-02/03).
9. **Add an E2E suite with two DEV test accounts, and component tests** for the four contexts.
