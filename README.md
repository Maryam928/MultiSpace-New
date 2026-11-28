# MultiSpace

Smart workspace manager with an OS-style task scheduler.
Current state: **real Supabase authentication** (sign up, log in, log out, password reset, protected routes, profile) on top of the frontend foundation. App pages still show temporary sample data until Phase 3.

## Requirements
- Node.js 20.19+ or 22+
- npm

## First-time setup
1. `npm install`
2. Copy `.env.example` to `.env` and fill in your Supabase URL and **publishable** key (never the secret / service_role key).
3. Do the one-time Supabase steps in **`SUPABASE_SETUP.md`** (run the SQL, set redirect URLs, e-mail options).

## Run
```bash
npm run dev
```
Open the address Vite prints (usually http://localhost:5173). Signed-out visitors land on `/login`; signed-in users on `/app`.
If you see "Supabase isn't set up yet", `.env` is missing or wrong (restart `npm run dev` after editing it).

## Check data isolation (needs your real Supabase project)
- SQL Editor: run `supabase/tests/profiles_rls.test.sql`, expect `ALL RLS TESTS PASSED`.
- Workspaces: run `supabase/tests/workspaces_rls.test.sql`, expect `ALL WORKSPACE RLS TESTS PASSED`.
- `npm run verify:rls` with two test accounts (instructions inside `SUPABASE_SETUP.md` §8).
- `npm run verify:spaces` to check workspace isolation.
- `npm run verify:vault` to verify Smart Code Vault project creation, immutable version uploads, GitHub sync, and version restoration.
- `npm run verify:apps` to test Connected Apps URL safety, presets catalog, and space-scoped launchers.
- `npm run verify:resources` to verify real metrics aggregation, time-series, and empty states.
- `npm run verify:i18n` to verify English/Arabic translation key parity and interpolation.

## Internationalization (i18n), RTL & Settings
- **Bilingual Interface (English & Arabic)**: Powered by one unified `LanguageContext` (`src/contexts/LanguageContext.jsx`) and flat dictionaries (`src/lib/i18n.js`). User-created content (space names, task titles, file names, app names) is never auto-translated.
- **Full RTL & Arabic Typography**: Switching to Arabic sets `dir="rtl"` and `lang="ar"` on `<html>`, activates Tailwind logical utilities (`ms-`, `pe-`, `start-`, `end-`), switches the UI font to **Cairo** (via Google Fonts), and keeps charts, code blocks, and URLs in `dir="ltr"`.
- **Theme & Persistence**: Light, Dark, and System theme modes plus Language choice are saved in `localStorage` (`ms-theme`, `ms-lang`) with no-flash startup scripts in `index.html`, and synced to `profiles` (`preferred_theme`, `preferred_language`) in Supabase.
- **User Profile**: Display name editing, email display, and profile image upload/removal backed by Supabase Storage (`space-files`).

## Resource Dashboard (Application Analytics)
- **Real Database Records**: Measures actual spaces, tasks, uploaded files, and Code Vault version archives from Supabase. Does not invent fake numbers.
- **Visual Analytics Charts**:
  - **Storage Distribution by Space**: Stacked bar chart comparing Space Files and Code Vault releases.
  - **Task Completion by Space**: Completed vs pending tasks per workspace.
  - **Task Priority Distribution**: Donut chart across P1 (Critical), P2 (High), P3 (Medium), P4 (Low), and P5 (Minimal).
  - **File Types Distribution**: Donut breakdown of PDFs, Images, Word documents, Spreadsheets, and Code/ZIP archives.
  - **Recent Activity Timeline**: Real daily time-series tracking tasks created, completed, and files uploaded over the selected date range.
- **Space and Date Range Filtering**: Filter by "All Spaces" or any individual space; filter activity by last 7, 14, or 30 days.
- **Honest Browser Measurements**: Clearly documents application-level resource analytics; does not claim to read host computer hardware CPU or RAM from a web browser.
- **Graceful Empty States**: Clean, user-friendly indicators when zero records exist in spaces.

## Connected Apps (Workspace Launchers)
- **Space-Scoped App Launchers**: Each Space maintains its own dedicated collection of web applications and tools.
- **Curated Suggestions by Space Category**:
  - **Work**: Gmail, LinkedIn, Google Calendar, Microsoft Teams.
  - **Coding**: GitHub, VS Code Web, Stack Overflow.
  - **Study**: Google Drive, Google Docs, Notion.
  - **Personal**: Google Calendar, Spotify, YouTube, Todoist.
- **Safe External Launches**: Enforces HTTPS/HTTP and safe registered app protocols (`vscode://`, `slack://`). Rejects unsafe schemes (`javascript:`, `data:`). Opens with `target="_blank"` and `rel="noopener noreferrer"`.
- **Full Custom Apps Support**: Users can add, edit, and remove custom tools, pick from 18 categorized icons, and choose custom color accents.
- **App Launcher Architecture**: Lightweight, high-performance launcher architecture clearly decoupled from heavy background OAuth integrations.

## Smart Code Vault (Coding Spaces)
- **Scoped to Coding Spaces**: Organizes projects and code repositories within dedicated Coding spaces.
- **Immutable Version History**: Upload project ZIP archives (up to 50 MB) securely to Supabase Storage (`space-files`).
- **Never Overwritten**: Historical versions are permanently preserved and can be downloaded anytime.
- **Active Version Restoration**: Any previous version can be marked as current active release while keeping all history intact.
- **GitHub Public API Integration**: Real-time repository metrics (stars, forks, issues, language, default branch) and latest commit details without exposing private tokens. Handles rate limits and specifies private repository requirements clearly.
- **Side-by-Side Changelog Compare**: Compare release notes between any two versions.

## Build for production
```bash
npm run build
npm run preview
```
On Vercel/Netlify add an SPA rewrite to `index.html` (D-18).

## Where things are
- `src/styles/index.css` — Tailwind v4 theme: colors, fonts, dark mode, animations (D-20)
- `src/data/sampleData.js` — temporary sample data and selectors (D-21)
- `src/lib/supabase.js` — the single Supabase client; `src/services/` — all Supabase calls (D-02)
- `src/contexts/AuthContext.jsx` — session + profile; `src/features/auth/` — route guards and auth UI pieces
- `supabase/` — SQL migration and RLS test; `scripts/verify-rls.mjs` — live isolation check
- `src/app/router.jsx` — all routes
- `src/components/ui` — reusable building blocks
- `src/components/layout` — sidebar, top bar, search, notifications, user menu
- `src/features/*/components` — feature-specific components
- `src/pages` — one file per page

See `COMPONENTS.md` for every component and its props.

## "Soon" buttons
Buttons for features that need a backend show a small **SOON** pill.
Clicking them shows a toast saying which phase will implement them. Nothing fakes saving.
