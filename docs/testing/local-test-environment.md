# MultiSpace: isolated local test environment

**Prepared:** 2026-12-16
**Method:** Option A, a separate local Supabase stack in Docker, with the real frontend and real database logic.

## 1. Why this environment exists

The local app and the live GitHub Pages site both use the **same hosted Supabase project**. Testing against it would mean testing against production.

This environment is a **separate, throw-away copy** that lives only on this computer:

- It has its own database, Auth, Storage and REST API, running in Docker.
- It holds only fictional users and data.
- It never loads the project's `.env`. It cannot reach the hosted project, and it refuses to try.

## 2. What runs where

| Part | What it is | Address | Real or simulated |
|---|---|---|---|
| Database (Postgres 17) | All 70+ migrations from `supabase/migrations/`, applied from scratch | `127.0.0.1:55322` | **Real** (same SQL, RLS, triggers, RPCs) |
| Auth (GoTrue) | Fictional users sign in with a password | via API `127.0.0.1:55321` | **Real** (local) |
| Storage | `space-files` bucket and its policies | via API | **Real** (local) |
| REST / Realtime | PostgREST and Realtime | via API | **Real** (local) |
| Frontend | The real `src/`, run by Vite with a separate config | `http://127.0.0.1:5180/MultiSpace-New/` | **Real** |
| Connected-App feeds (Gmail…) | The `app-feed` Edge Function is **not** run. The browser test answers `/functions/v1/app-feed` with a fixture feed for the signed-in account. | inside the browser test | **Simulated provider**; the client logic is real |
| MIA replies | `mia-chat` needs Gemini (hardcoded URL, API key). It is not run. | — | **Blocked** (see §7) |
| MIA "All spaces" context | The real `loadAllSpaces()` and `context.ts` code, run in Node against the local database | — | **Real server code**, without the Deno runtime |
| Studio (database viewer) | Optional | `http://127.0.0.1:55323` | local |
| Test mail inbox (Mailpit) | Catches any e-mail the local Auth sends | `http://127.0.0.1:55324` | local |

The **ports differ** from the older local stack (`tagroba`, 543xx), so the two can never be confused.

## 3. How isolation is enforced (and proven)

| # | Guard | Where | Proven by |
|---|---|---|---|
| 1 | The Supabase CLI always runs with `--workdir local-test/.work`. That folder is generated from the repository and contains **no** `project-ref` link file. | `local-test/lt.mjs` (`syncWorkdir`) | `assertWorkdirUnlinked()` runs before and after every CLI call |
| 2 | Commands that could reach a hosted project (`link`, `push`, `deploy`, `login`, `secrets`, `--linked`, `--db-url`, `--project-ref`) are refused. | `local-test/lt.mjs` (`FORBIDDEN`) | test **ISO-03** |
| 3 | The frontend reads its URL and key only from `local-test/.work/env/.env.localtest`, never from the root `.env`. Vite stops if the URL is not `http://127.0.0.1:55321` or if any variable mentions `supabase.co`. | `local-test/vite.localtest.config.mjs` | tests **ISO-01**, **ISO-02** |
| 4 | Every script reads the local URL through `assertLocalApiUrl()`. It refuses any other host or port, including the old 54321 stack. | `local-test/lib/safety.mjs` | test **ISO-03** |
| 5 | In every browser test, any request to a host other than the local API or app is **blocked**. A request to `*.supabase.co` **fails** the test. | `local-test/e2e/helpers.mjs` (`isolation` fixture) | every UI test |
| 6 | Hosted-project variables (`VITE_SUPABASE_*`, `SUPABASE_*`) are removed from the environment of every child process. | `local-test/lt.mjs` (`cleanEnv`) | code review |
| 7 | CLI output is filtered: keys, JWTs and database passwords are masked before anything is printed or saved. | `redact()` in `safety.mjs` | code review |
| 8 | Edge Functions are disabled in the local stack, so nothing can call Google, GitHub or Gemini. | `syncWorkdir()` sets `edge_runtime.enabled = false` | config |

**Things that were never done:**
- `supabase link`
- `db push`
- `functions deploy`
- any SQL against the hosted project
- any change to the root `.env`, `vite.config.js`, `supabase/config.jsonc` or `supabase/.temp`

The older local stack (`tagroba`) was **stopped, not deleted**.

## 4. Simple instructions (no expertise needed)

All commands are run in PowerShell from the project folder `D:\Users\DELL\Downloads\tagroba`.

### Step 1: open Docker
Open **Docker Desktop** and wait until it says **Engine running**.

### Step 2: start the test environment (first time, or after a restart)
```powershell
npm run lt -- up
```
This starts the local database and loads the fictional data. The first start takes 1–3 minutes. It ends with "✔ Isolated test environment ready".

### Step 3: open the app against the test data (optional, to look around)
```powershell
npm run lt -- app
```
Then open http://127.0.0.1:5180/MultiSpace-New/ and sign in with a fictional account from `test-accounts-and-fixtures.md`. Press `Ctrl+C` to stop it.

### Step 4: run the browser tests
```powershell
npm run lt -- test
```
This resets the data first, so every run starts the same. It takes about 10–15 minutes.

### Step 5: run the project's SQL tests on the local database
```powershell
npm run lt -- db-tests
```

### Step 6: view the results
- Short table: `local-test/results/summary.md`
- Full report with screenshots of failures:
```powershell
npm run lt -- report
```
- SQL test results: `local-test/results/db-tests.json`

### Reset the data (start fresh)
```powershell
npm run lt -- reset
```

### Stop everything
```powershell
npm run lt -- down
```
Data stays until the next `reset`.

### Run only one test
```powershell
npm run lt -- test -g "E2E-09"
```

## 5. Files

| Path | Purpose |
|---|---|
| `local-test/lt.mjs` | Single safe entry point (`npm run lt -- …`) |
| `local-test/lib/safety.mjs` | Isolation rules, ports, redaction |
| `local-test/lib/db-tests.mjs` | Runs `supabase/tests/*.sql` on the local test database container only |
| `local-test/lib/summarize.mjs` | Writes `results/summary.md` (skipped = BLOCKED, never PASS) |
| `local-test/fixtures/fixtures.mjs` | The fictional data (users, Spaces, tasks, files…) |
| `local-test/fixtures/seed.mjs` | Loads the fixtures **as each user**, through RLS, RPCs and triggers |
| `local-test/vite.localtest.config.mjs` | Real frontend, local env only, with an isolation guard |
| `local-test/playwright.config.mjs` | Browser tests on the installed Microsoft Edge (no browser download) |
| `local-test/e2e/*.spec.mjs` | The tests |
| `local-test/.work/` | Generated, git-ignored: CLI work folder, local keys, fixture IDs |
| `local-test/results/` | Generated, git-ignored: reports |

**Added to the project:**
- `@playwright/test` (devDependency, approved);
- the npm script `"lt": "node local-test/lt.mjs"`.

No application code was changed.

## 6. Real vs simulated: what a result means

- **Real logic:** React pages and contexts, services, RLS policies, triggers, RPCs, Storage policies and Auth, all from this repository and run locally.
- **Simulated infrastructure:**
  - the provider answer of `app-feed` (Gmail data is fixture data, served by the test);
  - the OAuth result rows in `connected_accounts` (written with the local service key, as the real `oauth-callback` function would).
- **Not validated here:**
  - the hosted project's settings (e.g. "Confirm email", E2E-07);
  - the deployed bundle;
  - Edge Functions in the Deno runtime;
  - real Google, GitHub and Gemini responses;
  - e-mail delivery;
  - realtime timing under load.

## 7. Known limits (blocked, not skipped silently)

| Area | Why | What would unblock it |
|---|---|---|
| MIA replies (MIA-03) | `mia-chat` supports only Gemini (hardcoded URL, needs a key). Running Edge Functions locally downloads Deno packages from esm.sh. | Your approval to run Edge Functions locally (a download), plus a test-only AI provider, or a Gemini key for a no-billing project |
| Real OAuth (Gmail, GitHub…) | Needs real provider apps and accounts | Out of scope for an isolated environment |
| E2E-07 "Confirm email" | A hosted-project setting | Check it in the Supabase Dashboard |
