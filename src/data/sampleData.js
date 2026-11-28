/**
 * TEMPORARY SAMPLE DATA
 * ---------------------
 * Realistic placeholder data so the UI can be designed before Supabase is
 * connected (Phase 2+). Shapes follow DATABASE_SCHEMA.md so that swapping
 * this file for the services layer later changes as little UI code as possible.
 *
 * Nothing here is saved anywhere. Dates are generated relative to "now"
 * so the dashboard always looks current.
 */

const DAY = 86400000;
function at(daysFromNow, hour = 9, minute = 0) {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return new Date(d.getTime() + daysFromNow * DAY).toISOString();
}

export const workspaces = [
  {
    id: 'ws-study', name: 'Study', type: 'study', color: 'sky', icon: 'book-open',
    description: 'Operating systems, databases and exam prep.',
    settings: { default_algorithm: 'sjf', rr_quantum: 30 }, is_archived: false,
  },
  {
    id: 'ws-coding', name: 'Coding', type: 'coding', color: 'violet', icon: 'braces',
    description: 'MultiSpace itself, side projects and practice repos.',
    settings: { default_algorithm: 'round_robin', rr_quantum: 45 }, is_archived: false,
  },
  {
    id: 'ws-work', name: 'Work', type: 'work', color: 'peach', icon: 'briefcase',
    description: 'Internship tasks, meetings and reports.',
    settings: { default_algorithm: 'priority_np', rr_quantum: 30 }, is_archived: false,
  },
  {
    id: 'ws-personal', name: 'Personal', type: 'personal', color: 'mint', icon: 'heart',
    description: 'Health, errands, reading and family plans.',
    settings: { default_algorithm: 'fcfs', rr_quantum: 30 }, is_archived: false,
  },
  {
    id: 'ws-design', name: 'Design Lab', type: 'custom', color: 'lavender', icon: 'palette',
    description: 'UI experiments and portfolio pieces.',
    settings: { default_algorithm: 'fcfs', rr_quantum: 30 }, is_archived: false,
  },
];

export const tasks = [
  // Study
  { id: 't-1', workspace_id: 'ws-study', title: 'Revise CPU scheduling chapter', description: 'FCFS, SJF, SRTF, Priority and Round Robin with worked examples.', status: 'in_progress', priority: 1, estimated_minutes: 90, due_at: at(1, 18) },
  { id: 't-2', workspace_id: 'ws-study', title: 'Solve DB normalization sheet', description: 'Questions 1–12, focus on 3NF and BCNF.', status: 'todo', priority: 2, estimated_minutes: 60, due_at: at(3, 23, 59) },
  { id: 't-3', workspace_id: 'ws-study', title: 'Summarize networking lecture 7', description: '', status: 'todo', priority: 3, estimated_minutes: 40, due_at: at(5, 12) },
  { id: 't-4', workspace_id: 'ws-study', title: 'Book study room for group session', description: '', status: 'done', priority: 4, estimated_minutes: 10, due_at: at(-1, 10) },
  { id: 't-5', workspace_id: 'ws-study', title: 'Past paper: OS final 2024', description: 'Timed, 2 hours.', status: 'todo', priority: 1, estimated_minutes: 120, due_at: at(-1, 20) },
  // Coding
  { id: 't-6', workspace_id: 'ws-coding', title: 'Build MultiSpace layout shell', description: 'Sidebar, topbar, theme toggle.', status: 'done', priority: 1, estimated_minutes: 180, due_at: at(0, 17) },
  { id: 't-7', workspace_id: 'ws-coding', title: 'Write Round Robin unit tests', description: 'Cover zero quantum and idle gaps.', status: 'in_progress', priority: 2, estimated_minutes: 75, due_at: at(2, 15) },
  { id: 't-8', workspace_id: 'ws-coding', title: 'Design RLS policies for tasks', description: '', status: 'todo', priority: 1, estimated_minutes: 60, due_at: at(4, 12) },
  { id: 't-9', workspace_id: 'ws-coding', title: 'Refactor Gantt chart offsets', description: '', status: 'todo', priority: 3, estimated_minutes: 45, due_at: null },
  { id: 't-10', workspace_id: 'ws-coding', title: 'Try Recharts RTL axis option', description: '', status: 'cancelled', priority: 5, estimated_minutes: 20, due_at: null },
  // Work
  { id: 't-11', workspace_id: 'ws-work', title: 'Prepare weekly status report', description: 'Include metrics from the dashboard.', status: 'todo', priority: 2, estimated_minutes: 50, due_at: at(0, 16) },
  { id: 't-12', workspace_id: 'ws-work', title: 'Review onboarding docs PR', description: '', status: 'in_progress', priority: 3, estimated_minutes: 30, due_at: at(1, 11) },
  { id: 't-13', workspace_id: 'ws-work', title: 'Client sync — agenda draft', description: '', status: 'done', priority: 2, estimated_minutes: 25, due_at: at(-2, 9) },
  { id: 't-14', workspace_id: 'ws-work', title: 'Update expense sheet', description: '', status: 'todo', priority: 4, estimated_minutes: 15, due_at: at(6, 17) },
  // Personal
  { id: 't-15', workspace_id: 'ws-personal', title: 'Morning run — 5 km', description: '', status: 'done', priority: 3, estimated_minutes: 35, due_at: at(0, 7) },
  { id: 't-16', workspace_id: 'ws-personal', title: 'Read 30 pages', description: 'Current book: Atomic Habits.', status: 'todo', priority: 4, estimated_minutes: 40, due_at: at(0, 22) },
  { id: 't-17', workspace_id: 'ws-personal', title: 'Call grandma', description: '', status: 'todo', priority: 2, estimated_minutes: 20, due_at: at(1, 19) },
  { id: 't-18', workspace_id: 'ws-personal', title: 'Renew gym membership', description: '', status: 'in_progress', priority: 3, estimated_minutes: 15, due_at: at(3, 18) },
  // Design Lab
  { id: 't-19', workspace_id: 'ws-design', title: 'Moodboard for portfolio v2', description: '', status: 'in_progress', priority: 3, estimated_minutes: 60, due_at: at(4, 20) },
  { id: 't-20', workspace_id: 'ws-design', title: 'Icon set exploration', description: '', status: 'todo', priority: 5, estimated_minutes: 45, due_at: null },
];

export const files = [
  { id: 'f-1', workspace_id: 'ws-study', name: 'OS Lecture 5 — Scheduling.pdf', mime_type: 'application/pdf', size_bytes: 4_812_000, created_at: at(-6, 10) },
  { id: 'f-2', workspace_id: 'ws-study', name: 'Normalization cheat sheet.png', mime_type: 'image/png', size_bytes: 1_240_000, created_at: at(-3, 14) },
  { id: 'f-3', workspace_id: 'ws-study', name: 'Networking notes.docx', mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size_bytes: 386_000, created_at: at(-2, 21) },
  { id: 'f-4', workspace_id: 'ws-study', name: 'Exam timetable.xlsx', mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size_bytes: 52_000, created_at: at(-9, 9) },
  { id: 'f-5', workspace_id: 'ws-coding', name: 'schema-draft.sql', mime_type: 'text/x-sql', size_bytes: 18_400, created_at: at(-1, 16) },
  { id: 'f-6', workspace_id: 'ws-coding', name: 'wireframes-v1.fig.zip', mime_type: 'application/zip', size_bytes: 12_600_000, created_at: at(-5, 11) },
  { id: 'f-7', workspace_id: 'ws-coding', name: 'gantt-reference.png', mime_type: 'image/png', size_bytes: 820_000, created_at: at(-4, 13) },
  { id: 'f-8', workspace_id: 'ws-work', name: 'Q4 status report.pdf', mime_type: 'application/pdf', size_bytes: 2_100_000, created_at: at(-7, 15) },
  { id: 'f-9', workspace_id: 'ws-work', name: 'Team photo.jpg', mime_type: 'image/jpeg', size_bytes: 3_400_000, created_at: at(-12, 12) },
  { id: 'f-10', workspace_id: 'ws-work', name: 'Expenses November.xlsx', mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size_bytes: 74_000, created_at: at(-1, 9) },
  { id: 'f-11', workspace_id: 'ws-personal', name: 'Gym plan.pdf', mime_type: 'application/pdf', size_bytes: 640_000, created_at: at(-8, 8) },
  { id: 'f-12', workspace_id: 'ws-personal', name: 'Passport scan.jpg', mime_type: 'image/jpeg', size_bytes: 1_900_000, created_at: at(-20, 18) },
  { id: 'f-13', workspace_id: 'ws-design', name: 'Portfolio moodboard.png', mime_type: 'image/png', size_bytes: 5_300_000, created_at: at(-2, 19) },
];

export const codeProjects = [
  { id: 'cp-1', workspace_id: 'ws-coding', name: 'MultiSpace', description: 'Smart workspace manager with an OS-style task scheduler.', language: 'JavaScript', repo_url: 'https://github.com/' },
  { id: 'cp-2', workspace_id: 'ws-coding', name: 'Scheduler Visualizer', description: 'Standalone playground for CPU scheduling algorithms.', language: 'JavaScript', repo_url: null },
  { id: 'cp-3', workspace_id: 'ws-coding', name: 'Python Data Lab', description: 'Notebooks and scripts for the data analysis course.', language: 'Python', repo_url: null },
];

export const codeVersions = [
  { id: 'cv-1', project_id: 'cp-1', version_label: 'v0.1.0', changelog: 'Project planning docs: context, schema, decisions and progress tracker.', snippet: null, storage_path: null, size_bytes: 0, created_at: at(-1, 20) },
  { id: 'cv-2', project_id: 'cp-1', version_label: 'v0.2.0', changelog: 'Frontend foundation: layout shell, theme, reusable UI kit and sample pages.', snippet: "export function cn(...classes) {\n  return classes.filter(Boolean).join(' ');\n}", snippet_language: 'javascript', storage_path: 'u-1/ws-coding/cp-1/cv-2.zip', size_bytes: 2_450_000, created_at: at(0, 21) },
  { id: 'cv-3', project_id: 'cp-2', version_label: 'v1.0.0', changelog: 'FCFS and SJF with metrics table.', snippet: "export function fcfs(processes) {\n  const sorted = [...processes].sort((a, b) => a.arrival - b.arrival);\n  let time = 0;\n  return sorted.map((p) => {\n    const start = Math.max(time, p.arrival);\n    time = start + p.burst;\n    return { id: p.id, start, end: time };\n  });\n}", snippet_language: 'javascript', storage_path: null, size_bytes: 0, created_at: at(-14, 18) },
  { id: 'cv-4', project_id: 'cp-2', version_label: 'v1.1.0', changelog: 'Added Round Robin with configurable quantum and a basic Gantt view.', snippet: null, storage_path: 'u-1/ws-coding/cp-2/cv-4.zip', size_bytes: 980_000, created_at: at(-6, 17) },
  { id: 'cv-5', project_id: 'cp-2', version_label: 'v1.2.0', changelog: 'SRTF and preemptive priority. Fixed tie-breaking on equal arrival times.', snippet: null, storage_path: 'u-1/ws-coding/cp-2/cv-5.zip', size_bytes: 1_120_000, created_at: at(-2, 22) },
  { id: 'cv-6', project_id: 'cp-3', version_label: 'v0.1.0', changelog: 'Initial pandas cleaning script.', snippet: "import pandas as pd\n\ndf = pd.read_csv('grades.csv')\ndf = df.dropna(subset=['score'])\nprint(df.describe())", snippet_language: 'python', storage_path: null, size_bytes: 0, created_at: at(-10, 15) },
];

export const shortcuts = [
  { id: 's-1', workspace_id: 'ws-study', name: 'University Portal', url: 'https://www.google.com/search?q=university+portal', icon: 'graduation-cap', color: 'sky' },
  { id: 's-2', workspace_id: 'ws-study', name: 'Google Scholar', url: 'https://scholar.google.com', icon: 'book-open', color: 'violet' },
  { id: 's-3', workspace_id: 'ws-study', name: 'Khan Academy', url: 'https://www.khanacademy.org', icon: 'sparkles', color: 'mint' },
  { id: 's-4', workspace_id: 'ws-coding', name: 'GitHub', url: 'https://github.com', icon: 'git-branch', color: 'violet' },
  { id: 's-5', workspace_id: 'ws-coding', name: 'VS Code', url: 'vscode://', icon: 'terminal', color: 'sky' },
  { id: 's-6', workspace_id: 'ws-coding', name: 'Supabase', url: 'https://supabase.com/dashboard', icon: 'database', color: 'mint' },
  { id: 's-7', workspace_id: 'ws-coding', name: 'MDN Web Docs', url: 'https://developer.mozilla.org', icon: 'globe', color: 'peach' },
  { id: 's-8', workspace_id: 'ws-work', name: 'Gmail', url: 'mailto:', icon: 'mail', color: 'rose' },
  { id: 's-9', workspace_id: 'ws-work', name: 'Google Calendar', url: 'https://calendar.google.com', icon: 'calendar', color: 'sky' },
  { id: 's-10', workspace_id: 'ws-work', name: 'Slack', url: 'slack://open', icon: 'message-square', color: 'lavender' },
  { id: 's-11', workspace_id: 'ws-personal', name: 'Spotify', url: 'https://open.spotify.com', icon: 'music', color: 'mint' },
  { id: 's-12', workspace_id: 'ws-design', name: 'Figma', url: 'https://www.figma.com', icon: 'palette', color: 'peach' },
];

export const notifications = [
  { id: 'n-1', type: 'deadline', title: 'Past paper: OS final 2024 is overdue', workspace_id: 'ws-study', created_at: at(0, 8), read: false },
  { id: 'n-2', type: 'deadline', title: 'Weekly status report is due today at 4 PM', workspace_id: 'ws-work', created_at: at(0, 9), read: false },
  { id: 'n-3', type: 'storage', title: 'Coding space is using 34% of its share of storage', workspace_id: 'ws-coding', created_at: at(-1, 18), read: false },
  { id: 'n-4', type: 'version', title: 'MultiSpace v0.2.0 saved to Code Vault', workspace_id: 'ws-coding', created_at: at(0, 21), read: true },
  { id: 'n-5', type: 'task', title: 'You completed 3 tasks yesterday. Nice work!', workspace_id: null, created_at: at(-1, 23), read: true },
];

/** Daily activity for the last 14 days (tasks created / completed, files uploaded). */
export const activity = Array.from({ length: 14 }, (_, i) => {
  const day = 13 - i;
  const seed = [3, 5, 2, 6, 4, 7, 3, 5, 8, 4, 6, 9, 5, 7][i];
  return {
    date: at(-day, 12),
    created: seed,
    completed: Math.max(1, seed - ((i * 7) % 4)),
    uploaded: (i * 5) % 4,
  };
});

// ---------- small selectors (will become services/hooks later) ----------

export function getWorkspace(id) {
  return workspaces.find((w) => w.id === id) || null;
}

export function tasksFor(workspaceId) {
  return workspaceId ? tasks.filter((t) => t.workspace_id === workspaceId) : tasks;
}

export function filesFor(workspaceId) {
  return workspaceId ? files.filter((f) => f.workspace_id === workspaceId) : files;
}

export function shortcutsFor(workspaceId) {
  return workspaceId ? shortcuts.filter((s) => s.workspace_id === workspaceId) : shortcuts;
}

export function projectsFor(workspaceId) {
  return workspaceId ? codeProjects.filter((p) => p.workspace_id === workspaceId) : codeProjects;
}

export function versionsFor(projectId) {
  return codeVersions
    .filter((v) => v.project_id === projectId)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}

/** Mirrors the planned `workspace_usage` view (DATABASE_SCHEMA §4). */
export function usageFor(workspaceId) {
  const t = tasksFor(workspaceId);
  const f = filesFor(workspaceId);
  const projectIds = projectsFor(workspaceId).map((p) => p.id);
  const vaultBytes = codeVersions
    .filter((v) => projectIds.includes(v.project_id))
    .reduce((sum, v) => sum + v.size_bytes, 0);
  const active = t.filter((x) => x.status !== 'cancelled');
  return {
    workspace_id: workspaceId,
    tasks_total: t.length,
    todo: t.filter((x) => x.status === 'todo').length,
    in_progress: t.filter((x) => x.status === 'in_progress').length,
    done: t.filter((x) => x.status === 'done').length,
    cancelled: t.filter((x) => x.status === 'cancelled').length,
    planned_minutes: active.reduce((s, x) => s + x.estimated_minutes, 0),
    completed_minutes: t.filter((x) => x.status === 'done').reduce((s, x) => s + x.estimated_minutes, 0),
    files_count: f.length,
    files_bytes: f.reduce((s, x) => s + x.size_bytes, 0),
    vault_bytes: vaultBytes,
    overdue: t.filter((x) => x.due_at && x.status !== 'done' && x.status !== 'cancelled' && new Date(x.due_at) < new Date()).length,
  };
}
