# MultiSpace — Project Context

Read this first. It is the short, current picture of the project. Details live in the other docs:
`DECISIONS.md` (why), `PROGRESS.md` (what's done), `COMPONENTS.md` (UI reference),
`SUPABASE_SETUP.md` (manual backend setup), `README.md` (how to run).

> Note: the original `PROJECT_CONTEXT.md` and `DATABASE_SCHEMA.md` were not in the archive this
> file was rebuilt from. This version is reconstructed from `DECISIONS.md`, `PROGRESS.md`,
> `README.md`, `COMPONENTS.md` and the code. If you have the originals (especially the open
> questions in "§8" that `PROGRESS.md` mentions, and the full schema), restore or merge them.

## 1. What it is
A smart workspace manager with an OS-style task scheduler. A user has several **spaces**
(study, coding, work, personal, custom). Each space has tasks, files, app shortcuts, resource
usage and (for coding spaces) a Code Vault. Planned: scheduler (FCFS, SJF, SRTF, Priority,
Round Robin), notes, deadlines/calendar, Arabic + RTL.

## 2. Stack
React 19 (JavaScript, no TypeScript) · Vite 7 · Tailwind CSS v4 (CSS-first theme) · React Router 7 ·
Recharts · Lucide icons · Supabase (`@supabase/supabase-js`) for Auth, Postgres, Storage.
No custom backend (D-01): the browser talks to Supabase with the **publishable key**; security is
enforced by Postgres Row Level Security.

## 3. Code map
```
src/lib/supabase.js        the ONE Supabase client (env-configured, refuses secret keys)
src/services/*.service.js  all Supabase calls (components never import the client) — D-02
src/contexts/              ThemeContext, ToastContext, AuthContext, WorkspaceContext (global state) — D-03
src/features/workspaces/   WorkspaceCard, WorkspaceIcon, SpaceModal, DeleteSpaceModal, useSpaceScope
src/features/auth/         route guards, AuthLayout, PasswordRules, ResendConfirmation
src/pages/                 one file per page (Login, Register, ForgotPassword, ResetPassword,
                           AuthCallback, ConfigError, MySpaces, SpaceLayout, SpaceOverview + app pages)
src/app/router.jsx         all routes and who may open them
src/lib/                   constants, navigation, validation, authErrors
src/data/sampleData.js     fallback selectors (D-21)
supabase/migrations/       SQL to run in Supabase (profiles, spaces_management)
supabase/tests/            SQL RLS isolation tests (profiles_rls, workspaces_rls)
scripts/verify-rls.mjs     live isolation check against the real project (`npm run verify:rls`)
scripts/verify-workspaces.mjs live workspace & isolation check (`npm run verify:spaces`)
```

## 4. Authentication (implemented — Phase 2)
- **Methods:** e-mail + password. Sign up, log in, log out, forgot password, reset password.
- **Sessions:** managed by supabase-js, stored in localStorage, auto-refreshed, synced across tabs.
  `AuthContext` exposes `{ loading, session, user, profile, profileReady, displayName, … }`.
- **Flow type:** PKCE. E-mail links carry a one-time `?code=` that the app exchanges itself on
  `/auth/callback` (confirm e-mail) and `/reset-password` (recovery). See D-22.
- **Routes:**
  | Path | Who can open it |
  |---|---|
  | `/app/**` | signed-in users only; others → `/login` (and returned to the page afterwards) |
  | `/login`, `/register`, `/forgot-password` | signed-out only; signed-in users → `/app` |
  | `/reset-password`, `/auth/callback` | anyone (they finish e-mail links) |
  | `/` | → `/app` if signed in, else `/login` |
- **Profile:** `public.profiles` (id = auth user id, display_name, avatar_url, preferred_language,
  preferred_theme, timestamps). Created by a DB trigger at sign-up. Editable on Settings.
- **UX rules:** friendly validation text, spinners + disabled controls while requests run, server
  errors mapped to plain language (`lib/authErrors.js`), no account enumeration on sign-up / reset.

## 5. Security model (must hold for every future table)
1. Every table has RLS enabled and policies of the form `user_id = (select auth.uid())` (D-05).
2. The browser role gets the minimum privileges (`revoke all`, then grant only what's needed;
   column-level `UPDATE` grants where fields must stay immutable). See the profiles migration as the pattern.
3. **Never** put the `service_role` / secret key in the frontend or any `VITE_*` variable.
   Anything needing it goes in a Supabase Edge Function. `lib/supabase.js` refuses such keys.
4. Each new table ships with an isolation test (two users, prove A can't read/modify B).
5. Until Phase 3, the Dashboard/Tasks/Files/etc. show **static demo data** that is not stored in
   Supabase and is identical for every account. The only per-user data in the database is `profiles`.

## 6. Environment
`.env` (git-ignored): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`. Template: `.env.example`.
Restart `npm run dev` after editing. Manual Supabase dashboard steps: `SUPABASE_SETUP.md`.

## 7. Conventions
Logical CSS (`ms-`, `pe-`, `start-`) for RTL · `dark:` styles on everything · full Tailwind class
names (no string-built classes) · features not yet built use `comingSoon={{ feature, phase }}`
(SOON pill + toast), never fake success · all backend calls in `src/services`.

## 8. Where we are
Foundation UI ✅ · Supabase Auth + profiles ✅ · Workspaces Management & RLS ✅ (Phase 3 complete) · Tasks Management & Pure JS CPU Scheduling Simulation Engine ✅ (Phase 4 complete) · Files Management, Supabase Storage & Educational I/O Disk Scheduling Simulation ✅ (Phase 9 complete: upload/download with private `space-files` bucket, signed URLs, previews, metadata & task conversion, pure JS FCFS & SSTF disk scheduling with SVG trajectory chart) · Notes, deadlines, vault, i18n: next phases (see `PROGRESS.md`).
