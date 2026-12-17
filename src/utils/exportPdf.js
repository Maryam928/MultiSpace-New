/**
 * MultiSpace · Styled PDF Export Utility
 * ---------------------------------------
 * Generates a clean, printable A4 report (via a hidden iframe + browser Save as PDF)
 * containing the user's profile, workspace summary, and organized tasks table.
 *
 * Uses native browser PDF rendering so both Arabic (RTL) and English (LTR), in Inter / IBM Plex Sans Arabic,
 * render with crisp vector text, exact colors, and proper ligatures.
 */

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function formatDate(iso, lang) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(d);
}

const STATUS_META = {
  todo:        { en: 'To do',       ar: 'للتنفيذ',     bg: '#f3ecff', fg: '#6d28d9' },
  in_progress: { en: 'In progress', ar: 'جارٍ التنفيذ', bg: '#dfeeff', fg: '#2457a3' },
  done:        { en: 'Done',        ar: 'مكتمل',       bg: '#d6f7e8', fg: '#156f54' },
  cancelled:   { en: 'Cancelled',   ar: 'ملغى',        bg: '#ffe9dc', fg: '#b44023' },
};

const PRIORITY_META = {
  1: { en: 'P1 · Urgent',  ar: 'P1 · عاجل',    bg: '#ffe4e6', fg: '#be123c' },
  2: { en: 'P2 · High',    ar: 'P2 · عالية',   bg: '#ffe9dc', fg: '#b44023' },
  3: { en: 'P3 · Medium',  ar: 'P3 · متوسطة',  bg: '#fef3c7', fg: '#b45309' },
  4: { en: 'P4 · Low',     ar: 'P4 · منخفضة',  bg: '#efeff5', fg: '#535369' },
  5: { en: 'P5 · Minimal', ar: 'P5 · طفيفة',   bg: '#efeff5', fg: '#6f6f86' },
};

export function exportUserReportPdf({
  lang = 'en',
  account = {},
  workspaces = [],
  tasks = [],
  files = [],
  apps = [],
}) {
  const isAr = lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const spaceMap = new Map(workspaces.map((w) => [w.id, w.name]));

  const totalTasks = tasks.length;
  const doneTasks = tasks.filter((t) => t.status === 'done').length;
  const openTasks = tasks.filter((t) => t.status === 'todo' || t.status === 'in_progress').length;
  const donePct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  const initials = (account.displayName || account.email || 'MS')
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const labels = isAr
    ? {
        reportTitle: 'تقرير بيانات MultiSpace',
        exportedAt: 'تاريخ التصدير',
        email: 'البريد الإلكتروني',
        language: 'اللغة',
        langName: 'العربية',
        spaces: 'المساحات',
        totalTasks: 'إجمالي المهام',
        completed: 'المكتملة',
        pending: 'قيد التنفيذ',
        files: 'الملفات',
        apps: 'التطبيقات',
        spacesSection: 'ملخص المساحات',
        spaceName: 'اسم المساحة',
        spaceType: 'النوع',
        spaceTasks: 'المهام',
        spaceDesc: 'الوصف',
        tasksSection: 'قائمة المهام',
        taskTitle: 'المهمة',
        taskSpace: 'المساحة',
        taskStatus: 'الحالة',
        taskPriority: 'الأولوية',
        taskDuration: 'المدة',
        taskDeadline: 'الموعد النهائي',
        noTasks: 'لا توجد مهام مسجلة.',
        noSpaces: 'لا توجد مساحات مسجلة.',
        mins: 'د',
      }
    : {
        reportTitle: 'MultiSpace Data Report',
        exportedAt: 'Exported on',
        email: 'Email',
        language: 'Language',
        langName: 'English',
        spaces: 'Spaces',
        totalTasks: 'Total Tasks',
        completed: 'Completed',
        pending: 'Open Tasks',
        files: 'Files',
        apps: 'Connected Apps',
        spacesSection: 'Workspaces Summary',
        spaceName: 'Space',
        spaceType: 'Category',
        spaceTasks: 'Tasks',
        spaceDesc: 'Description',
        tasksSection: 'Tasks Overview',
        taskTitle: 'Task',
        taskSpace: 'Space',
        taskStatus: 'Status',
        taskPriority: 'Priority',
        taskDuration: 'Est. Time',
        taskDeadline: 'Deadline',
        noTasks: 'No tasks recorded yet.',
        noSpaces: 'No workspaces recorded yet.',
        mins: 'm',
      };

  const avatarBlock = account.avatarUrl
    ? `<img src="${esc(account.avatarUrl)}" alt="Avatar" class="avatar-img" />`
    : `<div class="avatar-fallback">${esc(initials)}</div>`;

  const spaceRowsHtml = workspaces.length
    ? workspaces
        .map((w) => {
          const count = tasks.filter((t) => t.workspace_id === w.id).length;
          return `
            <tr>
              <td><strong>${esc(w.name)}</strong></td>
              <td><span class="pill pill-neutral">${esc(w.type || 'custom')}</span></td>
              <td>${count}</td>
              <td class="muted">${esc(w.description || '—')}</td>
            </tr>`;
        })
        .join('')
    : `<tr><td colspan="4" class="empty">${labels.noSpaces}</td></tr>`;

  const taskRowsHtml = tasks.length
    ? tasks
        .map((tk) => {
          const st = STATUS_META[tk.status] || STATUS_META.todo;
          const pr = PRIORITY_META[tk.priority] || PRIORITY_META[3];
          const spaceName = spaceMap.get(tk.workspace_id) || '—';
          const mins = tk.estimated_minutes ? `${tk.estimated_minutes}${labels.mins}` : '—';
          return `
            <tr>
              <td>
                <div class="task-title">${esc(tk.title)}</div>
                ${tk.description ? `<div class="task-desc">${esc(tk.description)}</div>` : ''}
              </td>
              <td>${esc(spaceName)}</td>
              <td><span class="pill" style="background:${st.bg};color:${st.fg}">${isAr ? st.ar : st.en}</span></td>
              <td><span class="pill" style="background:${pr.bg};color:${pr.fg}">${isAr ? pr.ar : pr.en}</span></td>
              <td>${esc(mins)}</td>
              <td>${formatDate(tk.deadline || tk.due_at, lang)}</td>
            </tr>`;
        })
        .join('')
    : `<tr><td colspan="6" class="empty">${labels.noTasks}</td></tr>`;

  const html = `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="UTF-8" />
  <title>${esc(labels.reportTitle)} - ${esc(account.displayName || '')}</title>
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      margin: 0;
      font-family: "Inter", "IBM Plex Sans Arabic", sans-serif;
      color: #161625;
      background: #ffffff;
      font-size: 12px;
      line-height: 1.5;
    }
    .header {
      background: linear-gradient(135deg, #6d28d9 0%, #8b5cf6 60%, #a27cec 100%);
      color: #ffffff;
      border-radius: 18px;
      padding: 20px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 18px;
    }
    .profile { display: flex; align-items: center; gap: 14px; }
    .avatar-img, .avatar-fallback {
      width: 54px; height: 54px; border-radius: 999px;
      border: 2px solid rgba(255,255,255,0.65);
      object-fit: cover; flex-shrink: 0;
    }
    .avatar-fallback {
      display: grid; place-items: center;
      background: rgba(255,255,255,0.2);
      font-weight: 700; font-size: 18px; color: #fff;
    }
    .brand-tag { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; opacity: 0.85; font-weight: 600; }
    .user-name { font-size: 20px; font-weight: 700; margin: 2px 0; }
    .user-meta { font-size: 11.5px; opacity: 0.9; }
    .export-meta { text-align: ${isAr ? 'left' : 'right'}; font-size: 11px; opacity: 0.9; }
    .stats {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: 10px;
      margin-bottom: 20px;
    }
    .stat {
      border: 1px solid #e3e3ec;
      background: #f7f7fb;
      border-radius: 12px;
      padding: 10px 12px;
    }
    .stat-label { font-size: 10.5px; color: #6f6f86; font-weight: 600; }
    .stat-value { font-size: 17px; font-weight: 700; color: #161625; margin-top: 2px; }
    h2 {
      font-size: 14px;
      font-weight: 700;
      color: #4c1d95;
      margin: 18px 0 8px;
      padding-bottom: 4px;
      border-bottom: 2px solid #ede9fe;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid #e3e3ec;
      border-radius: 10px;
      overflow: hidden;
      margin-bottom: 14px;
    }
    th {
      background: #f5f3ff;
      color: #4c1d95;
      font-size: 11px;
      font-weight: 700;
      text-align: ${isAr ? 'right' : 'left'};
      padding: 9px 10px;
      border-bottom: 1px solid #ddd6fe;
    }
    td {
      padding: 8px 10px;
      border-bottom: 1px solid #efeff5;
      vertical-align: top;
      font-size: 11.5px;
    }
    tr:last-child td { border-bottom: none; }
    tr { page-break-inside: avoid; }
    .pill {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 600;
      white-space: nowrap;
    }
    .pill-neutral { background: #efeff5; color: #535369; }
    .task-title { font-weight: 600; color: #161625; }
    .task-desc { font-size: 10.5px; color: #6f6f86; margin-top: 2px; }
    .muted { color: #6f6f86; }
    .empty { text-align: center; color: #6f6f86; padding: 18px; }
  </style>
</head>
<body>
  <div class="header">
    <div class="profile">
      ${avatarBlock}
      <div>
        <div class="brand-tag">${esc(labels.reportTitle)}</div>
        <div class="user-name">${esc(account.displayName || 'MultiSpace User')}</div>
        <div class="user-meta" dir="ltr">${esc(account.email || '')}</div>
      </div>
    </div>
    <div class="export-meta">
      <div><strong>${esc(labels.exportedAt)}:</strong> ${formatDate(new Date().toISOString(), lang)}</div>
      <div><strong>${esc(labels.language)}:</strong> ${esc(labels.langName)}</div>
    </div>
  </div>

  <div class="stats">
    <div class="stat"><div class="stat-label">${esc(labels.spaces)}</div><div class="stat-value">${workspaces.length}</div></div>
    <div class="stat"><div class="stat-label">${esc(labels.totalTasks)}</div><div class="stat-value">${totalTasks}</div></div>
    <div class="stat"><div class="stat-label">${esc(labels.completed)}</div><div class="stat-value">${doneTasks} (${donePct}%)</div></div>
    <div class="stat"><div class="stat-label">${esc(labels.pending)}</div><div class="stat-value">${openTasks}</div></div>
    <div class="stat"><div class="stat-label">${esc(labels.files)}</div><div class="stat-value">${files.length}</div></div>
    <div class="stat"><div class="stat-label">${esc(labels.apps)}</div><div class="stat-value">${apps.length}</div></div>
  </div>

  <h2>${esc(labels.spacesSection)}</h2>
  <table>
    <thead>
      <tr>
        <th>${esc(labels.spaceName)}</th>
        <th>${esc(labels.spaceType)}</th>
        <th>${esc(labels.spaceTasks)}</th>
        <th>${esc(labels.spaceDesc)}</th>
      </tr>
    </thead>
    <tbody>${spaceRowsHtml}</tbody>
  </table>

  <h2>${esc(labels.tasksSection)}</h2>
  <table>
    <thead>
      <tr>
        <th>${esc(labels.taskTitle)}</th>
        <th>${esc(labels.taskSpace)}</th>
        <th>${esc(labels.taskStatus)}</th>
        <th>${esc(labels.taskPriority)}</th>
        <th>${esc(labels.taskDuration)}</th>
        <th>${esc(labels.taskDeadline)}</th>
      </tr>
    </thead>
    <tbody>${taskRowsHtml}</tbody>
  </table>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } finally {
      setTimeout(() => iframe.remove(), 1500);
    }
  };

  // Wait briefly for web fonts / avatar image to render before opening the PDF print dialog
  iframe.onload = () => setTimeout(triggerPrint, 350);
  setTimeout(triggerPrint, 900);
}
