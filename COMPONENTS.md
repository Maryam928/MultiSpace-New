# MultiSpace — Component Reference

Frontend foundation, 2026-11-22. All components are JavaScript + Tailwind v4, with Lucide icons. Charts use Recharts.

## Conventions
- **Logical spacing** (`ms-`, `pe-`, `start-`, `end-`, `text-start`) everywhere, ready for Arabic RTL (D-12).
- **Dark mode**: every component has `dark:` styles. Theme lives in `ThemeContext` (D-13).
- **Not implemented yet**: `Button` and `IconButton` take `comingSoon={{ feature, phase }}`. This shows a SOON pill (or dot) and a toast naming the phase. Phase names live in `PHASES` in `lib/constants.js`.
- **Space-scoped pages**: `useSpaceScope()` tells a page whether it is global (`/app/tasks`) or inside a space (`/app/w/:id/tasks`).

## Contexts (`src/contexts`)
| Component | Purpose | API |
|---|---|---|
| `ThemeProvider` / `useTheme()` | light / dark / system, saved in localStorage, no-flash script in `index.html` | `{ theme, resolved, setTheme, toggleTheme }` |
| `LanguageProvider` / `useT()` | EN / AR i18n, RTL/LTR toggling on `<html>`, localStorage (`ms-lang`) + Supabase profile sync | `{ lang, isRTL, setLang, t }` |
| `AuthProvider` / `useAuth()` | Supabase session + profile, auth actions (`signIn`, `signUp`, `signOut`, `requestPasswordReset`, `resendConfirmation`, `exchangeCode`, `updatePassword`, `updateProfile`) | `{ loading, session, user, profile, profileReady, profileLoading, profileError, displayName, … }` |
| `WorkspaceProvider` / `useWorkspaces()` | Supabase spaces list, space CRUD actions, live per-space usage stats, independent tasks/files | `{ workspaces, loading, error, refreshWorkspaces, createSpace, updateSpace, deleteSpace, seedStarterSpaces, getSpace, getUsageFor }` |
| `ToastProvider` / `useToast()` | toast stack, bottom of screen | `toast({ title, description, type })`, `comingSoon(feature, phase)` |

## UI kit (`src/components/ui`)
| Component | Props | Notes |
|---|---|---|
| `Button` | `variant` primary·secondary·soft·ghost·danger, `size` sm·md·lg, `icon`, `iconEnd`, `loading`, `comingSoon` | primary has purple gradient + glow; `loading` shows a spinner and disables it |
| `SoonPill` | `onDark` | the "SOON" label |
| `IconButton` | `icon`, `label` (required), `size`, `variant`, `badge`, `comingSoon` | badge = count bubble |
| `Card`, `CardHeader` | `as`, `interactive`, `padded` / `title`, `subtitle`, `icon`, `action` | rounded-3xl, soft shadow, hover lift |
| `Badge`, `PriorityBadge`, `StatusBadge` | `tone`, `dot`, `icon` / `priority`, `compact` / `status` | priority 1 = rose … 5 = neutral |
| `ProgressBar` | `value` 0–100, `color`, `size`, `label` | gradient fill, aria progressbar |
| `StatCard` | `icon`, `label`, `value`, `hint`, `tone` | headline numbers |
| `Avatar` | `name`, `src`, `size` | renders profile image with initials-on-gradient fallback |
| `SearchInput` | `value`, `onChange(string)`, `placeholder` | clear button |
| `SegmentedControl` | `options [{value,label,icon,count}]`, `value`, `onChange`, `size` | view toggles and filters |
| `Dropdown`, `DropdownItem` | `trigger({open,toggle})`, `children({close})`, `align`, `width` | closes on outside click / Esc |
| `Modal` | `open`, `onClose`, `title`, `description`, `footer`, `size` | bottom sheet on mobile, Esc closes |
| `EmptyState` | `icon`, `title`, `description`, `action` | dashed friendly placeholder |
| `PageHeader` | `eyebrow`, `title`, `description`, `actions` | top of global pages |
| `Field`, `Input`, `PasswordInput`, `Select`, `Switch` | standard form props; `Select` takes `options` | `Field` takes `error` (marks the control `aria-invalid` and links the message); `PasswordInput` adds show/hide; `Switch` is RTL-aware |
| `Alert` | `tone` error·success·info, `title` | inline form-level message |
| `Spinner`, `FullPageLoader` | `className` / `label` | loading indicators |

## Layout (`src/components/layout`)
| Component | Purpose |
|---|---|
| `AppShell` | fixed sidebar ≥1024px, slide-in drawer below; sticky top bar; `<Outlet/>` |
| `Sidebar`, `Logo` (`Logo.jsx`: `to`, `tone="onDark"`, `asStatic`) | main nav, spaces list with open-task counts, storage card |
| `Topbar` | menu button (mobile), search, theme toggle, notifications, user menu |
| `GlobalSearch` | command palette (Ctrl/⌘ K): pages, spaces, tasks, files, projects, apps; arrow keys + Enter navigate |
| `NotificationsMenu` | unread badge, mark one/all read (in memory), click opens the related space |
| `UserMenu` | real name + e-mail, profile, usage, settings, theme switch, **sign out (real)** |
| `ThemeToggle` | light ↔ dark |

## Charts (`src/components/charts`, `src/features/resources/components`)
| Component | Shows |
|---|---|
| `ChartCard`, `ChartLegend` | card wrapper with fixed height + legend |
| `useChartTheme()` | axis/grid/tooltip colors for the current theme |
| `StorageDistributionChart` | real files + Code Vault bytes per space (stacked bars) |
| `TaskCompletionBySpaceChart` | completed vs pending tasks across workspaces (bars) |
| `TaskPriorityChart` | tasks by priority level P1 to P5 (donut) |
| `FileTypesChart` | categorized documents, images, and archives by bytes/count (donut) |
| `ActivityTimelineChart` | real daily time-series of tasks and file uploads over 7/14/30 days (area) |

## Feature components (`src/features`)
| Feature | Components |
|---|---|
| workspaces | `WorkspaceIcon`, `WorkspaceCard` (with action menu & live metrics), `useSpaceScope`, `SpaceModal` (create & edit with live preview), `DeleteSpaceModal` (confirmation dialog) |
| tasks | `TaskFilters` (list/table/board views), `TaskList`, `TaskTable` (sortable columns, actions, status toggles), `KanbanBoard`, `TaskDetailsModal` (real complete, edit, delete), `DueLabel`, `TaskModal` (create & edit task with arrival, burst, priority, deadline), `DeleteTaskModal` (permanent deletion confirmation) |
| scheduler | `CpuScheduler` (interactive CPU simulation), `GanttChart` (visual timeline with idle periods), `AlgorithmComparison` (side-by-side performance metrics), `AlgorithmExplanation` (analogies, rules, assumptions), `DiskScheduler` (I/O queue seek simulation, FCFS vs SSTF, SVG trajectory graph) |
| files | `FileTypeIcon` + `fileKind()`, `FileGrid`, `FileTable`, `FileDropzone` (real drag-and-drop), `FileUploadModal` (metadata, size/format validation), `FilePreviewModal` (images, PDF, text via signed URLs), `FileDetailsModal` (metadata edit, signed download, task conversion), `DeleteFileModal` (safe deletion) |
| codeVault | `ProjectCard`, `CurrentVersionHero` (prominent active version, signed download, restoration indicator), `GitHubRepoCard` (live repo stats, commit SHA, author, date, rate limits), `VersionTimeline` (timeline milestones, signed ZIP download, restore/mark-as-current action), `CreateProjectModal` (name, desc, repo, coding space selector), `UploadVersionModal` (ZIP dropzone, semantic versioning, release notes), `EditProjectModal`, `ChangelogCompare` |
| shortcuts | `ShortcutCard` (safe launch, direct mini-window button, inline edit & delete actions, domain indicator), `AppViewerModal` (OS-style floating companion window with interactive embeds & mini-window trigger), `SuggestedAppsBar` (curated space presets for Work, Coding, Study, Personal), `IconPicker` (18 categorized icons + 6 color accents), `AddAppModal` (assign space, quick presets, URL validation), `EditAppModal` (edit details, reassign space, remove app), `openMiniWindow()`, `getEmbedUrl()`, `validateAppUrl()`, `isSafeUrl()`, `linkKind()` |

## Auth (`src/features/auth/components`, `src/pages`)
| Component | Purpose |
|---|---|
| `ProtectedRoute`, `PublicOnlyRoute`, `RootRedirect` (`routeGuards.jsx`) | who may open which routes (see PROJECT_CONTEXT §4) |
| `AuthLayout` | brand panel + centred card frame for all auth pages |
| `PasswordRules` | live password checklist |
| `ResendConfirmation` | "resend confirmation e-mail" button with its own states |
| Pages | `LoginPage`, `RegisterPage`, `ForgotPasswordPage`, `ResetPasswordPage`, `AuthCallbackPage`, `ConfigErrorPage` |

## Pages and routes
| Route | Page | Working interactions |
|---|---|---|
| `/login` `/register` `/forgot-password` | Auth pages | signed-out only |
| `/reset-password` `/auth/callback` | Finish e-mail links | any state |
| `/app` | Dashboard | stats, spaces, today's focus → task details, activity, recent files, quick launch |
| `/app/spaces` | My Spaces | search, type filter |
| `/app/w/:id` | Space layout + Overview | header, tabs (Vault only for coding), stats, top tasks, files, apps |
| `/app/tasks`, `/app/w/:id/tasks` | Task Manager | search, status, priority, space filter, sort, list/board, details |
| `/app/files`, `/app/w/:id/files` | Files | search, type filter, grid/table, details |
| `/app/vault`, `/app/w/:id/vault` | Code Vault | project switch (`?project=`), timeline, copy snippet, compare changelogs |
| `/app/apps`, `/app/w/:id/apps` | Connected Apps | search, open link/app |
| `/app/resources`, `/app/w/:id/resources` | Resource Dashboard | charts, per-space breakdown |
| `/app/settings` | Settings | profile (name, avatar upload/remove, e-mail), theme (light/dark/system), language (EN/AR + RTL) |
| `*` | Not found | back to dashboard |
