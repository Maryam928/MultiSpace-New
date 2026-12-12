/**
 * Builds the compact, read-only SPACE DATA text MIA sees.
 * Every query uses the caller's own client (RLS), filtered to ONE workspace id that was
 * already verified. Only metadata is sent: no file contents, no code snippets, no personal
 * file notes, no URLs, no other users' identities.
 */
// deno-lint-ignore-file no-explicit-any
type Client = any;

const MAX_CONTEXT_CHARS = 9000;

const clip = (s: unknown, n: number) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
/** Accepts only a real IANA zone (e.g. "Africa/Cairo"); anything else falls back to UTC. */
export function safeTimeZone(tz: unknown): string {
  if (typeof tz !== 'string' || tz.length > 64) return 'UTC';
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

function makeDateFormatter(timeZone: string) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone, weekday: 'short', year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  return (d: string | null) => (d ? fmt.format(new Date(d)) : '');
}

export type ContextStats = {
  tasks: number;
  openTasks: number;
  overdueTasks: number;
  files: number;
  apps: number;
  projects: number;
};

export async function buildSpaceContext(
  db: Client,
  ws: { id: string; name: string; description: string | null; type: string },
  opts: { timeZone?: string } = {},
): Promise<{ text: string; stats: ContextStats }> {
  const timeZone = safeTimeZone(opts.timeZone);
  const day = makeDateFormatter(timeZone);
  const isCoding = ws.type === 'coding';
  const [tasksRes, filesRes, appsRes, projectsRes, hiddenRes] = await Promise.all([
    db
      .from('tasks')
      .select('id, title, description, status, priority, deadline, estimated_minutes, completed_at')
      .eq('workspace_id', ws.id)
      .order('deadline', { ascending: true, nullsFirst: false })
      .limit(80),
    db
      .from('files')
      .select('id, title, file_name, category, status, deadline, priority, mime_type, folder:file_folders(name)')
      .eq('workspace_id', ws.id)
      .order('created_at', { ascending: false })
      .limit(30),
    db.from('connected_apps').select('app_name').eq('workspace_id', ws.id).limit(20),
    isCoding
      ? db
          .from('code_projects')
          .select('id, project_name, description, code_versions(version_name, changelog, created_at)')
          .eq('workspace_id', ws.id)
          .order('updated_at', { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] }),
    // The caller's personal Trash (RLS: own rows only). Hidden items are left out.
    db.from('user_hidden_items').select('entity_type, entity_id').eq('workspace_id', ws.id),
  ]);

  const hidden: any[] = (hiddenRes as any).data || [];
  const hiddenTasks = new Set(hidden.filter((h) => h.entity_type === 'task').map((h) => h.entity_id));
  const hiddenFiles = new Set(hidden.filter((h) => h.entity_type === 'file').map((h) => h.entity_id));

  const tasks: any[] = (tasksRes.data || []).filter((t: any) => !hiddenTasks.has(t.id));
  const open = tasks.filter((t) => t.status !== 'done');
  const done = tasks.filter((t) => t.status === 'done');
  const now = Date.now();
  const overdue = open.filter((t) => t.deadline && new Date(t.deadline).getTime() < now);

  const lines: string[] = [];
  lines.push(`Space: ${clip(ws.name, 100)} (type: ${ws.type || 'custom'})`);
  lines.push(`User's time zone: ${timeZone}. All dates below are in this time zone. Now: ${day(new Date().toISOString())}`);
  if (ws.description) lines.push(`Description: ${clip(ws.description, 400)}`);
  lines.push('');
  lines.push(`Tasks: ${tasks.length} total · ${open.length} open · ${done.length} done · ${overdue.length} overdue`);
  lines.push('Priority scale: P1 = most urgent … P5 = least urgent.');
  for (const t of open.slice(0, 40)) {
    const parts = [
      `- [${t.status}] ${clip(t.title, 120)}`,
      `P${t.priority}`,
      t.deadline ? `due ${day(t.deadline)}${new Date(t.deadline).getTime() < now ? ' (OVERDUE)' : ''}` : 'no deadline',
      t.estimated_minutes ? `~${t.estimated_minutes} min` : '',
    ].filter(Boolean);
    lines.push(parts.join(' · '));
    if (t.description) lines.push(`    ${clip(t.description, 160)}`);
  }
  if (open.length > 40) lines.push(`  …and ${open.length - 40} more open tasks`);
  if (done.length) {
    lines.push(`Recently done: ${done.slice(0, 8).map((t) => clip(t.title, 60)).join('; ')}`);
  }

  const files: any[] = (filesRes.data || []).filter((f: any) => !hiddenFiles.has(f.id));
  if (files.length) {
    lines.push('');
    lines.push(`Files (names and metadata only; the user can attach a file to a message to share its content): ${files.length}`);
    for (const f of files) {
      const parts = [
        `- ${clip(f.title || f.file_name, 100)}`,
        f.folder?.name ? `in folder "${clip(f.folder.name, 60)}"` : '',
        f.category ? `category ${clip(f.category, 30)}` : '',
        f.status ? `status ${clip(f.status, 20)}` : '',
        f.deadline
          ? `due ${day(f.deadline)}${
              new Date(f.deadline).getTime() < now && !/^(done|completed|archived)$/i.test(f.status || '') ? ' (OVERDUE)' : ''
            }`
          : '',
      ].filter(Boolean);
      lines.push(parts.join(' · '));
    }
  }

  const apps: any[] = appsRes.data || [];
  if (apps.length) {
    lines.push('');
    lines.push(`Connected app shortcuts: ${apps.map((a) => clip(a.app_name, 40)).join(', ')}`);
  }

  const projects: any[] = (projectsRes as any).data || [];
  if (projects.length) {
    lines.push('');
    lines.push('Code projects (version history only, no source code):');
    for (const p of projects) {
      lines.push(`- ${clip(p.project_name, 80)}${p.description ? `: ${clip(p.description, 150)}` : ''}`);
      const versions = [...(p.code_versions || [])]
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 3);
      for (const v of versions) {
        lines.push(`    • ${clip(v.version_name, 40)}${v.changelog ? ` — ${clip(v.changelog, 200)}` : ''}`);
      }
    }
  }

  let text = lines.join('\n');
  if (text.length > MAX_CONTEXT_CHARS) text = `${text.slice(0, MAX_CONTEXT_CHARS)}\n…(truncated)`;
  return {
    text,
    stats: {
      tasks: tasks.length,
      openTasks: open.length,
      overdueTasks: overdue.length,
      files: files.length,
      apps: apps.length,
      projects: projects.length,
    },
  };
}

const MAX_ALL_CONTEXT_CHARS = 12_000;

/**
 * SPACE DATA for "All spaces" mode: every space the caller can open (RLS decides which),
 * grouped by space. Same rules as buildSpaceContext: metadata only, own Trash left out.
 */
export async function buildAllSpacesContext(
  db: Client,
  spaces: Array<{ id: string; name: string; description: string | null; type: string }>,
  opts: { timeZone?: string } = {},
): Promise<{ text: string; stats: ContextStats & { spaces: number } }> {
  const timeZone = safeTimeZone(opts.timeZone);
  const day = makeDateFormatter(timeZone);
  const ids = spaces.map((s) => s.id);
  const empty = { data: [] };
  const [tasksRes, filesRes, appsRes, projectsRes, hiddenRes] = ids.length
    ? await Promise.all([
        db
          .from('tasks')
          .select('id, workspace_id, title, status, priority, deadline, estimated_minutes')
          .in('workspace_id', ids)
          .order('deadline', { ascending: true, nullsFirst: false })
          .limit(200),
        db.from('files').select('id, workspace_id, title, file_name').in('workspace_id', ids)
          .order('created_at', { ascending: false }).limit(60),
        db.from('connected_apps').select('workspace_id, app_name').in('workspace_id', ids).limit(60),
        db.from('code_projects').select('workspace_id, project_name').in('workspace_id', ids).limit(30),
        db.from('user_hidden_items').select('entity_type, entity_id, workspace_id'),
      ])
    : [empty, empty, empty, empty, empty];

  const hidden: any[] = (hiddenRes as any).data || [];
  const hiddenOf = (type: string) => new Set(hidden.filter((h) => h.entity_type === type).map((h) => h.entity_id));
  const hiddenSpaces = hiddenOf('space');
  const hiddenTasks = hiddenOf('task');
  const hiddenFiles = hiddenOf('file');
  const visible = spaces.filter((s) => !hiddenSpaces.has(s.id));
  const inVisible = (r: any) => visible.some((s) => s.id === r.workspace_id);

  const tasks: any[] = ((tasksRes as any).data || []).filter((t: any) => !hiddenTasks.has(t.id) && inVisible(t));
  const files: any[] = ((filesRes as any).data || []).filter((f: any) => !hiddenFiles.has(f.id) && inVisible(f));
  const apps: any[] = ((appsRes as any).data || []).filter(inVisible);
  const projects: any[] = ((projectsRes as any).data || []).filter(inVisible);
  const now = Date.now();
  const isOverdue = (t: any) => t.status !== 'done' && t.deadline && new Date(t.deadline).getTime() < now;
  const open = tasks.filter((t) => t.status !== 'done' && t.status !== 'cancelled');
  const overdue = open.filter(isOverdue);

  const lines: string[] = [];
  lines.push(`Scope: ALL of the user's spaces (${visible.length}).`);
  lines.push(`User's time zone: ${timeZone}. All dates below are in this time zone. Now: ${day(new Date().toISOString())}`);
  lines.push(`Totals: ${tasks.length} tasks · ${open.length} open · ${overdue.length} overdue · ${files.length} files`);
  lines.push('Priority scale: P1 = most urgent … P5 = least urgent.');
  for (const s of visible) {
    const sTasks = open.filter((t) => t.workspace_id === s.id);
    const sDone = tasks.filter((t) => t.workspace_id === s.id && t.status === 'done');
    lines.push('');
    lines.push(`## Space "${clip(s.name, 80)}" (type: ${s.type || 'custom'}) — ${sTasks.length} open · ${sDone.length} done`);
    if (s.description) lines.push(`Description: ${clip(s.description, 200)}`);
    for (const t of sTasks.slice(0, 15)) {
      lines.push([
        `- [${t.status}] ${clip(t.title, 100)}`,
        `P${t.priority}`,
        t.deadline ? `due ${day(t.deadline)}${isOverdue(t) ? ' (OVERDUE)' : ''}` : 'no deadline',
        t.estimated_minutes ? `~${t.estimated_minutes} min` : '',
      ].filter(Boolean).join(' · '));
    }
    if (sTasks.length > 15) lines.push(`  …and ${sTasks.length - 15} more open tasks`);
    if (sDone.length) lines.push(`Recently done: ${sDone.slice(0, 5).map((t) => clip(t.title, 50)).join('; ')}`);
    const sFiles = files.filter((f) => f.workspace_id === s.id);
    if (sFiles.length) lines.push(`Files: ${sFiles.slice(0, 10).map((f) => clip(f.title || f.file_name, 50)).join('; ')}`);
    const sApps = apps.filter((a) => a.workspace_id === s.id);
    if (sApps.length) lines.push(`Apps: ${sApps.map((a) => clip(a.app_name, 30)).join(', ')}`);
    const sProjects = projects.filter((p) => p.workspace_id === s.id);
    if (sProjects.length) lines.push(`Code projects: ${sProjects.map((p) => clip(p.project_name, 40)).join(', ')}`);
  }

  let text = lines.join('\n');
  if (text.length > MAX_ALL_CONTEXT_CHARS) text = `${text.slice(0, MAX_ALL_CONTEXT_CHARS)}\n…(truncated)`;
  return {
    text,
    stats: {
      spaces: visible.length,
      tasks: tasks.length,
      openTasks: open.length,
      overdueTasks: overdue.length,
      files: files.length,
      apps: apps.length,
      projects: projects.length,
    },
  };
}
