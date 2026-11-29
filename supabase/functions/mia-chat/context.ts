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
  const [tasksRes, filesRes, appsRes, projectsRes] = await Promise.all([
    db
      .from('tasks')
      .select('title, description, status, priority, deadline, estimated_minutes, completed_at')
      .eq('workspace_id', ws.id)
      .order('deadline', { ascending: true, nullsFirst: false })
      .limit(80),
    db
      .from('files')
      .select('title, file_name, category, status, deadline, priority, mime_type, folder:file_folders(name)')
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
  ]);

  const tasks: any[] = tasksRes.data || [];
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

  const files: any[] = filesRes.data || [];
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
