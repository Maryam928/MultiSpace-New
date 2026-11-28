# MultiSpace — Architecture Decision Log

Format: each decision has an ID, status, context, decision and consequences.
Statuses: **Accepted**, **Proposed** (awaiting owner confirmation), **Superseded**.
When a decision changes, add a new entry that supersedes the old one. Don't edit history.

---

### D-01 · Single-page app talking directly to Supabase (no custom backend)
**Status:** Accepted · **Date:** 2026-11-22
**Context:** The stack is React + Supabase, and the app must be beginner-friendly.
**Decision:** There is no Node/Express server. The React app uses `@supabase/supabase-js` with the anon key. All security is enforced by Postgres RLS and Storage policies.
**Consequences:** Less code and simpler deployment as a static site. RLS must be correct (R1). Anything that needs secrets later would use Supabase Edge Functions.

### D-02 · Feature-based folder structure + services layer
**Status:** Accepted
**Decision:** Code is grouped by feature (`src/features/tasks`, …). All Supabase calls live in `src/services/*.service.js`. Components never import the Supabase client directly.
**Consequences:** Each feature is easy to find and understand. Changing a query happens in one place.

### D-03 · State management: React Context + custom hooks (no Redux/Zustand/React Query)
**Status:** Accepted
**Context:** Beginner-friendliness and a minimal dependency list.
**Decision:** Context holds only global state (auth, theme, active workspace, toasts). Feature data is loaded by custom hooks (`useTasks`) that return `{ data, loading, error, refresh, create, update, remove }`.
**Consequences:** Easy to learn. There is no automatic caching, so data is refetched when a page mounts. If performance suffers later, TanStack Query can be adopted behind the same hook interface (new decision required).

### D-04 · Routing with `react-router-dom`
**Status:** Accepted (addition to the stated stack)
**Reason:** The app has many pages and nested workspace routes. React Router is the standard, beginner-documented choice.

### D-05 · `user_id` on every table (denormalized)
**Status:** Accepted
**Decision:** Every workspace child table stores `user_id` as well as `workspace_id`.
**Consequences:** RLS policies become a simple `user_id = auth.uid()`, which is fast and readable. Insert/update checks also verify workspace ownership so the two columns can't disagree.

### D-06 · Allowed values via `text` + `CHECK`, not Postgres ENUM
**Status:** Accepted
**Reason:** Easier to change in migrations. The same values are mirrored in `src/lib/constants.js`.

### D-07 · Code Vault restricted to `coding` workspaces, enforced in DB too
**Status:** Accepted
**Decision:** The UI hides the Vault for other types, and a trigger rejects `code_projects` in non-coding workspaces.
**Consequences:** If a user changes a workspace's type away from `coding` while it has projects, the change is **blocked** with a message (projects must be removed first). This avoids hidden data.

### D-08 · Scheduler is pure JavaScript, separate from UI and DB
**Status:** Accepted
**Decision:** `src/features/scheduler/algorithms/*.js` export functions shaped like `(processes, options) => { timeline, perTask, metrics }`. They have no React or Supabase imports and are tested with Vitest.
**Definitions:**
- Process = task. Burst = `estimated_minutes`. Priority = `priority` (1 = highest).
- Arrival = minutes between the task's `arrival_at` and the earliest `arrival_at` among the selected tasks. An optional "all arrive at 0" toggle is offered.
- Tie-breaking (all algorithms): earlier arrival first, then lower priority number, then title order. This makes results deterministic.
- Idle gaps (no task available) appear as "Idle" segments in the Gantt chart and count against CPU utilization.
- Round Robin: newly arriving processes enter the ready queue **before** the preempted process is re-queued (textbook convention, documented in the UI).
**Consequences:** Results can be verified against textbook examples. The simulation never changes tasks unless the user presses "Apply schedule".

### D-09 · Saved schedule runs store snapshots
**Status:** Accepted
**Reason:** History must stay accurate after tasks are edited or deleted. The run stores its input and output as JSONB.

### D-10 · "Resource usage" = application-level resources
**Status:** Proposed (confirm with owner)
**Context:** Browsers cannot reliably read real CPU or RAM.
**Decision:** Track storage, time load (planned vs completed minutes), task statistics, deadlines and activity per workspace, with OS-style visuals. Browser storage estimate is optional and labeled.

### D-11 · App shortcuts = URLs and app protocols only
**Status:** Accepted
**Decision:** Shortcuts open with `window.open(url, '_blank', 'noopener')`. `javascript:` and `data:` schemes are rejected in the UI and by a DB check.

### D-12 · i18n with `i18next` + `react-i18next`, RTL through `dir` and logical utilities
**Status:** Accepted (addition to the stated stack)
**Decision:** JSON translation files per language. `<html dir>` switches between `ltr` and `rtl`. Tailwind logical utilities (`ms-`, `pe-`, `start-`, `text-start`) are used, and `ml-`/`mr-`/`left-`/`right-` are avoided except when deliberately direction-independent. The language preference is saved to the profile and localStorage.

### D-13 · Dark mode with Tailwind `class` strategy
**Status:** Accepted
**Decision:** `ThemeContext` toggles the `dark` class on `<html>`. The options are light, dark and system (follow the OS). The preference is saved to the profile and localStorage, and an inline script in `index.html` prevents a flash of the wrong theme on load.

### D-14 · Colorful design via per-workspace accent colors
**Status:** Accepted
**Decision:** Each workspace has a color key from a curated palette (indigo, violet, pink, rose, orange, amber, emerald, teal, sky, blue). Every key has tested light and dark shades with sufficient contrast. The full class names are listed in a map so Tailwind doesn't purge them.
**Note (2026-11-22):** The foundation uses the brand palette keys `violet`, `sky`, `mint`, `peach`, `lavender`, `rose` (`ACCENTS` in `src/lib/constants.js`). More keys can be added to the same map.

### D-15 · Private storage + signed URLs
**Status:** Accepted
**Decision:** All buckets are private. The path starts with `user_id`. Files are served through short-lived signed URLs.

### D-16 · Tooling: Vitest for logic tests, ESLint for quality, JSDoc for shapes
**Status:** Accepted
**Reason:** There is no TypeScript (requirement). JSDoc and tests on the scheduler cover the riskiest logic.

### D-17 · Fonts: Inter (English) and Cairo (Arabic)
**Status:** Proposed
**Decision:** Loaded via Google Fonts or self-hosted. The font family switches with the language.

### D-18 · Deployment target: Vercel or Netlify (static)
**Status:** Proposed
**Decision:** SPA fallback rewrite to `index.html`. Environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

### D-19 · Default workspaces created on signup by DB trigger
**Status:** Accepted
**Reason:** It is guaranteed even if the client fails mid-signup, and it keeps onboarding instant.

### D-20 · Tailwind CSS v4 with CSS-first configuration
**Status:** Accepted · **Date:** 2026-11-22
**Context:** Tailwind v4 is the current version. It replaces `tailwind.config.js` with an `@theme` block in CSS and a Vite plugin.
**Decision:** Use `tailwindcss` v4 + `@tailwindcss/vite`. Design tokens (brand purple, soft blue `sky`, `mint`, `peach`, `lavender`, neutral `ink` scale, shadows, animations) live in `src/styles/index.css`. Dark mode uses `@custom-variant dark (&:where(.dark, .dark *))`, which keeps the `class` strategy from D-13. There is no `tailwind.config.js` and no PostCSS config.
**Consequences:** One fewer config file. Class names listed in maps (D-14) still need to be written in full so Tailwind finds them. The important modifier is written at the end (`bg-white!`).

### D-21 · Temporary sample data + "Soon" convention before Supabase
**Status:** Accepted · **Date:** 2026-11-22
**Decision:** Until Phase 2, pages read from `src/data/sampleData.js`, which follows the DATABASE_SCHEMA shapes and has small selector functions (`tasksFor`, `usageFor`…). Nothing pretends to save. Only pure UI actions work: navigation, search, filters, view toggles, theme, modals, opening links, copying snippets. Every action that needs a backend uses `comingSoon={{ feature, phase }}`, which shows a SOON pill and a toast naming the phase.
**Consequences:** The UI can be reviewed now. In Phase 3+ the selectors are replaced by services + hooks with the same data shapes, and the matching SOON flags are removed.

### D-22 · Auth uses PKCE with manual handling of e-mail links
**Status:** Accepted · **Date:** 2026-11-23
**Context:** Confirm-e-mail and reset-password links must sign the person in safely and give clear results for expired, reused or wrongly opened links.
**Decision:** The Supabase client uses `flowType: 'pkce'` and `detectSessionInUrl: false`. Links arrive as `?code=…`; the pages `/auth/callback` and `/reset-password` call `exchangeCodeForSession` themselves (deduplicated per code, because React StrictMode runs effects twice). Errors Supabase puts in the URL (`error_code`, query or hash) are read and shown as friendly messages. Sign-out uses `scope: 'local'`.
**Consequences:** No tokens in URLs; results are deterministic (no race with React rendering). A link must be opened in the **same browser** that requested it (the code verifier lives in that browser's storage); the app explains this, and for a confirm-e-mail link opened elsewhere it asks the user to log in because the address is already confirmed. Supabase's *Redirect URLs* list must include `/auth/callback` and `/reset-password` (see `SUPABASE_SETUP.md`).

### D-23 · `profiles` table: RLS + least-privilege grants + signup trigger
**Status:** Accepted · **Date:** 2026-11-23
**Decision:** `public.profiles` (one row per user, `id` = `auth.users.id`, cascade delete). RLS on; `select` and `update` policies only, both `id = (select auth.uid())`; **no insert/delete policy** (rows are created by a `SECURITY DEFINER` trigger with `search_path = ''`, removed by cascade). Table privileges are revoked from `anon`/`authenticated` and re-granted minimally: `select`, and column-level `update (display_name, preferred_language, preferred_theme)`. `avatar_url` is not user-writable until the avatar feature validates it. The sign-up name comes from user metadata, so the trigger trims/limits it and has fallbacks.
**Consequences:** A user can't read or alter another user's profile, change `id`/`created_at`, or create profile rows. E-mail is never copied into `profiles` (single source: `auth.users`). This is the pattern for every later table (D-05).

### D-24 · Environment variable names (supersedes the names in D-01 and D-18)
**Status:** Accepted · **Date:** 2026-11-23
**Decision:** `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (Supabase's new "publishable" key, the successor to the `anon` key; a legacy `anon` JWT also works). `VITE_SUPABASE_ANON_KEY` from D-18 is not used. `lib/supabase.js` refuses to start (and `<ConfigErrorPage>` explains why) when variables are missing, the URL is invalid, or the key is a secret/`service_role` key.
**Consequences:** `.env.example` contains placeholders only.

### D-25 · The app shell waits for the profile before rendering
**Status:** Accepted · **Date:** 2026-11-23
**Context:** Right after a page reload the session is known before the profile has loaded. Falling back to the name stored in sign-up metadata showed a stale name (wrong after the user edits their profile).
**Decision:** `AuthContext` exposes `profileReady` (true once the first profile fetch has finished, even if it failed). `ProtectedRoute` shows a loader until then. Metadata/e-mail fallbacks are used only when the row is missing or cannot be loaded.
**Consequences:** One short extra loading moment on first load; the header and greeting never flash a wrong name.

### D-26 · Storage quota is a constant until Storage is built
**Status:** Accepted · **Date:** 2026-11-23
**Decision:** The fake `currentUser` in sample data is removed. `STORAGE_QUOTA_BYTES` (500 MB) lives in `src/lib/constants.js`. It must become a server-controlled value (not user-editable; not in the user-writable profile columns) in Phase 9.

### D-27 · Real Workspace Management with Supabase RLS
**Status:** Accepted · **Date:** 2026-11-23
**Context:** Users need full CRUD for spaces (Create, Read, Update, Delete) with customized icons, colors, descriptions, and categories.
**Decision:** All workspace operations are connected to `public.workspaces` in Supabase. Row Level Security enforces that users can only select, insert, update, and delete rows where `user_id = (select auth.uid())`. Table privileges for `anon` are revoked, while `authenticated` is granted minimum necessary CRUD permissions.
**Consequences:** Eliminates static placeholder spaces. Spaces persist in the database, with automatic cascade deletion for space child items.

### D-28 · Independent Space Data Architecture
**Status:** Accepted · **Date:** 2026-11-23
**Context:** Each space must have its own independent data (tasks, files, connected apps, code projects) without cross-space contamination.
**Decision:** Child tables (`tasks`, `files`, `connected_apps`, `code_projects`, `code_versions`) store both `workspace_id` and `user_id`. Queries inside a space (`/app/w/:workspaceId/...`) filter strictly by `workspace_id = workspaceId`. Deleting a space cascades to delete its child data automatically via foreign key `on delete cascade`.
**Consequences:** Complete data isolation between spaces and between users. Space overview and navigation tabs load real independent data.

### D-29 · Pure JavaScript CPU Scheduling Simulation Engine
**Status:** Accepted · **Date:** 2026-11-23
**Context:** Users require an educational CPU scheduling simulator supporting FCFS, SJF (Non-preemptive), Priority (Non-preemptive), and Round Robin (Preemptive).
**Decision:** All scheduling algorithms are implemented in pure JavaScript (`src/lib/scheduling/index.js`) completely separated from UI/React components. Inputs are normalized immutably without mutating original objects or losing IDs. Tie-breaking rules: when burst/priority are tied, earliest arrival time wins; when arrivals are also tied, original input index is preserved. In Round Robin, newly arrived processes during an execution slice are admitted to the ready queue before the preempted task is re-queued.
**Consequences:** Clean separation of concerns, 100% deterministic results, easily tested with automated unit tests (`scripts/test-scheduling.test.mjs`).

### D-30 · Task Attributes & Scheduling Schema
**Status:** Accepted · **Date:** 2026-11-23
**Context:** Tasks require priority, burst time, arrival time, and deadlines for both productivity and OS scheduling simulation.
**Decision:** `tasks` table stores `priority` (integer, where smaller number = higher priority: 1 High, 2 Medium, 3 Low), `estimated_minutes` (mapped to CPU burst time), `arrival_at` (timestamptz, mapped to arrival time), `deadline` (timestamptz), `status` ('todo', 'in_progress', 'done', 'cancelled'), and `description`.
**Consequences:** Seamless integration between real user task management and the scheduling simulation engine.

### D-31 · Unified Tasks Management & Interactive Scheduler UI
**Status:** Accepted · **Date:** 2026-11-23
**Context:** Users need full task CRUD (table, list, board), search, filtering, and sorting, plus an interactive CPU scheduling view with Gantt chart and algorithm comparison.
**Decision:** `TasksPage` offers a segmented switcher between `Tasks Management` (with List, Table, and Kanban views) and `CPU Scheduling Simulation`. The scheduler UI includes algorithm selection, Time Quantum control, dataset switching (space tasks or 4 educational presets), color-coded Gantt chart with CPU idle intervals, process metrics table, algorithm comparison cards, and beginner-friendly conceptual explanations.
**Consequences:** High user engagement, beginner-friendly OS concept demonstration, and complete task management workflows.

### D-32 · Private Supabase Storage & File Management Architecture
**Status:** Accepted · **Date:** 2026-11-24
**Context:** Users need secure file storage per space with previews, downloads, metadata (title, category, priority, notes, deadline, status), and optional task linking.
**Decision:** Files are stored in a private Supabase Storage bucket named `space-files`. Path convention is `<user_id>/<workspace_id>/<timestamp>_<random>_<sanitized_name>` enforcing multi-tenant isolation via storage RLS policies where `(storage.foldername(name))[1] = auth.uid()::text`. File access uses short-lived signed URLs (1 hour expiry) for both previews and downloads. If database metadata insertion fails, the uploaded storage file is immediately cleaned up. Deleting a file record removes both the DB entry and the physical storage object.
**Consequences:** Zero cross-tenant leakage, immune to filename collisions, completely private file assets, and clean space quota management.

### D-33 · Educational Secondary Storage I/O Disk Scheduling Simulation
**Status:** Accepted · **Date:** 2026-11-24
**Context:** Educational OS curriculum requires interactive demonstration of disk arm movement and I/O request queue optimization.
**Decision:** Pure JavaScript engine (`src/lib/scheduling/diskScheduling.js`) implements FCFS (FIFO arrival order) and SSTF (greedy shortest seek distance). Calculates individual seek steps, total head movement, and percentage travel distance reduction. Rendered in React with a responsive SVG seek trajectory graph, side-by-side KPI cards, and step-by-step movement logs. Prominent educational disclaimers clarify that no browser access to physical disk drives occurs.
**Consequences:** Clear pedagogical understanding of disk seek latency, convoy effects, and seek time minimization.




