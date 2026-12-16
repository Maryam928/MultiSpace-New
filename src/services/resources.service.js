/**
 * MultiSpace · Resource Metrics & Analytics Service
 * --------------------------------------------------
 * Aggregates real application-level resource metrics from database records:
 *  - Workspaces count & configuration
 *  - Real task states (total, completed, in-progress, todo, cancelled, priorities)
 *  - Real file metrics (count, total bytes, mime type categories)
 *  - Real Code Vault version archives storage
 *  - Real activity timeline (tasks created/completed, files uploaded)
 *
 * Rules:
 *  - Strictly uses real database records; does not invent fake metrics.
 *  - Does not claim to measure the host machine's physical hardware CPU/RAM.
 *  - Categorizes mime types into user-friendly groups (PDFs, Images, Code, etc.).
 */
import { completedSeries, lastLocalDays, localDayKey } from '../lib/dashboardStats';
import { supabase } from '../lib/supabase';
import { getAllTasksForUser } from './tasks.service';
import { getAllFilesForUser } from './files.service';
import { getAllProjectsForUser } from './codeVault.service';

/**
 * Grouping helper for file MIME types into high-level categories for charts.
 */
export function categorizeMimeType(mimeType, fileName = '') {
  const mime = (mimeType || '').toLowerCase();
  const name = (fileName || '').toLowerCase();

  if (mime.includes('pdf') || name.endsWith('.pdf')) {
    return 'PDF Documents';
  }
  if (
    mime.startsWith('image/') ||
    name.endsWith('.png') ||
    name.endsWith('.jpg') ||
    name.endsWith('.jpeg') ||
    name.endsWith('.webp') ||
    name.endsWith('.svg')
  ) {
    return 'Images';
  }
  if (
    mime.includes('word') ||
    mime.includes('document') ||
    name.endsWith('.docx') ||
    name.endsWith('.doc') ||
    name.endsWith('.txt') ||
    name.endsWith('.md')
  ) {
    return 'Word & Text';
  }
  if (
    mime.includes('sheet') ||
    mime.includes('excel') ||
    mime.includes('csv') ||
    name.endsWith('.xlsx') ||
    name.endsWith('.xls') ||
    name.endsWith('.csv')
  ) {
    return 'Spreadsheets';
  }
  if (
    mime.includes('zip') ||
    mime.includes('compressed') ||
    mime.includes('tar') ||
    name.endsWith('.zip') ||
    name.endsWith('.tar.gz')
  ) {
    return 'Archives & Code';
  }
  return 'Other Files';
}

/**
 * Maps task priority numbers (1 to 5) to human-readable names and colors.
 */
export const PRIORITY_LABELS = {
  1: { label: 'Critical (P1)', color: '#f43f5e' }, // rose
  2: { label: 'High (P2)', color: '#f26d3d' },     // peach
  3: { label: 'Medium (P3)', color: '#8b5cf6' },   // violet
  4: { label: 'Low (P4)', color: '#3b8beb' },      // sky
  5: { label: 'Minimal (P5)', color: '#22ad80' },  // mint
};

/**
 * Builds a real daily activity time-series for the specified number of days (7, 14, 30, or all).
 */
export function buildRealActivitySeries(tasks = [], files = [], days = 14) {
  const now = new Date();
  const seriesLength = days === 'all' ? 30 : Math.min(Number(days) || 14, 60);

  // Day buckets are device-local calendar days. Every timestamp is keyed with the same
  // local-day helper; mixing local midnight with toISOString() (UTC) shifted the chart
  // by one day and dropped today's completions east of UTC (audit DASH-01).
  const buckets = lastLocalDays(seriesLength, now).map(({ key, timestamp }) => ({
    dateStr: key,
    timestamp,
    label: new Date(timestamp).toLocaleDateString(document.documentElement.lang === 'ar' ? 'ar-u-nu-latn' : undefined, { month: 'short', day: 'numeric' }),
    created: 0,
    completed: 0,
    filesUploaded: 0,
  }));

  const bucketMap = new Map(buckets.map((b) => [b.dateStr, b]));

  // 1. Tally tasks created
  tasks.forEach((t) => {
    const bucket = bucketMap.get(localDayKey(t.created_at));
    if (bucket) bucket.created += 1;
  });

  // 2. Tally tasks completed, by their completion time only (an edit to an old
  //    finished task changes updated_at but is not a new completion).
  completedSeries(tasks, seriesLength, now).forEach((day) => {
    const bucket = bucketMap.get(day.key);
    if (bucket) bucket.completed = day.completed;
  });

  // 3. Tally files uploaded
  files.forEach((f) => {
    const bucket = bucketMap.get(localDayKey(f.created_at));
    if (bucket) bucket.filesUploaded += 1;
  });

  return buckets;
}

/**
 * Fetches real Code Vault versions for the user to accurately measure
 * code storage archives per space.
 */
export async function fetchVaultStorageForUser(userId) {
  if (!supabase || !userId) return { data: [], error: null };

  try {
    const { data: projects, error: pErr } = await supabase
      .from('code_projects')
      .select('id, workspace_id');

    if (pErr || !projects || !projects.length) {
      return { data: [], error: pErr };
    }

    const projectIds = projects.map((p) => p.id);
    const projectSpaceMap = new Map(projects.map((p) => [p.id, p.workspace_id]));

    const { data: versions, error: vErr } = await supabase
      .from('code_versions')
      .select('id, project_id, file_size, storage_path')
      .in('project_id', projectIds);

    if (vErr || !versions) {
      return { data: [], error: vErr };
    }

    // Sum vault storage bytes per workspace_id
    const vaultBytesPerSpace = new Map();
    versions.forEach((v) => {
      const spaceId = projectSpaceMap.get(v.project_id);
      if (!spaceId) return;
      const size = Number(v.file_size) || 0;
      vaultBytesPerSpace.set(spaceId, (vaultBytesPerSpace.get(spaceId) || 0) + size);
    });

    return { data: vaultBytesPerSpace, error: null };
  } catch (err) {
    return { data: new Map(), error: err };
  }
}

/**
 * Calculates full real dashboard analytics across workspaces, tasks, files, and code vault.
 */
export async function calculateRealResourceMetrics({
  userId,
  workspaces = [],
  tasks = [],
  files = [],
  selectedSpaceId = 'all',
  dateRangeDays = 14,
}) {
  // 1. Fetch real Code Vault storage
  const { data: vaultSpaceMap } = await fetchVaultStorageForUser(userId);
  const vaultMap = vaultSpaceMap instanceof Map ? vaultSpaceMap : new Map();

  // 2. Filter data by selected space
  const isScoped = selectedSpaceId && selectedSpaceId !== 'all';
  const targetWorkspaces = isScoped
    ? workspaces.filter((w) => w.id === selectedSpaceId)
    : workspaces;

  const targetTasks = isScoped
    ? tasks.filter((t) => t.workspace_id === selectedSpaceId)
    : tasks;

  const targetFiles = isScoped
    ? files.filter((f) => f.workspace_id === selectedSpaceId)
    : files;

  // 3. Compute High-Level Metrics
  const spacesCount = targetWorkspaces.length;
  const tasksTotal = targetTasks.length;
  const tasksCompleted = targetTasks.filter((t) => t.status === 'done').length;
  const tasksPending = targetTasks.filter(
    (t) => t.status === 'todo' || t.status === 'in_progress',
  ).length;
  const tasksCancelled = targetTasks.filter((t) => t.status === 'cancelled').length;

  const filesCount = targetFiles.length;
  const filesBytes = targetFiles.reduce((sum, f) => sum + (Number(f.file_size || f.size_bytes) || 0), 0);

  const vaultBytes = isScoped
    ? (vaultMap.get(selectedSpaceId) || 0)
    : Array.from(vaultMap.values()).reduce((sum, b) => sum + b, 0);

  const totalStorageBytes = filesBytes + vaultBytes;

  // Time metrics
  const plannedMinutes = targetTasks
    .filter((t) => t.status !== 'cancelled')
    .reduce((sum, t) => sum + (Number(t.estimated_minutes) || 0), 0);

  const completedMinutes = targetTasks
    .filter((t) => t.status === 'done')
    .reduce((sum, t) => sum + (Number(t.estimated_minutes) || 0), 0);

  // 4. Distribution by Space (Storage & Tasks)
  const spaceAnalytics = targetWorkspaces.map((w) => {
    const sTasks = tasks.filter((t) => t.workspace_id === w.id);
    const sFiles = files.filter((f) => f.workspace_id === w.id);
    const sFileBytes = sFiles.reduce((s, f) => s + (Number(f.file_size || f.size_bytes) || 0), 0);
    const sVaultBytes = vaultMap.get(w.id) || 0;

    return {
      id: w.id,
      name: w.name,
      type: w.type,
      color: w.color,
      tasksTotal: sTasks.length,
      tasksCompleted: sTasks.filter((t) => t.status === 'done').length,
      tasksPending: sTasks.filter((t) => t.status === 'todo' || t.status === 'in_progress').length,
      filesCount: sFiles.length,
      filesBytes: sFileBytes,
      vaultBytes: sVaultBytes,
      totalBytes: sFileBytes + sVaultBytes,
    };
  });

  // 5. Priority Distribution
  const priorityCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  targetTasks.forEach((t) => {
    const p = Number(t.priority) || 3;
    if (priorityCounts[p] !== undefined) priorityCounts[p] += 1;
    else priorityCounts[3] += 1;
  });

  const priorityData = Object.entries(priorityCounts)
    .map(([p, count]) => ({
      priority: Number(p),
      name: PRIORITY_LABELS[p]?.label || `P${p}`,
      color: PRIORITY_LABELS[p]?.color || '#8b5cf6',
      count,
    }))
    .filter((r) => r.count > 0);

  // 6. File Types Distribution
  const fileTypeMap = new Map();
  targetFiles.forEach((f) => {
    const category = categorizeMimeType(f.mime_type, f.file_name || f.name);
    const current = fileTypeMap.get(category) || { count: 0, bytes: 0 };
    current.count += 1;
    current.bytes += Number(f.file_size || f.size_bytes) || 0;
    fileTypeMap.set(category, current);
  });

  // If there are vault archives, add them to categories
  if (vaultBytes > 0) {
    const existing = fileTypeMap.get('Archives & Code') || { count: 0, bytes: 0 };
    existing.bytes += vaultBytes;
    fileTypeMap.set('Archives & Code', existing);
  }

  const FILE_TYPE_COLORS = {
    'PDF Documents': 'var(--color-brand-500)', // follows the chosen theme
    'Images': '#3b8beb',          // sky
    'Word & Text': '#8b5cf6',     // violet
    'Spreadsheets': '#22ad80',    // mint
    'Archives & Code': '#f26d3d', // peach
    'Other Files': '#a27cec',     // lavender
  };

  const fileTypesData = Array.from(fileTypeMap.entries()).map(([name, stat]) => ({
    name,
    count: stat.count,
    bytes: stat.bytes,
    color: FILE_TYPE_COLORS[name] || '#8b5cf6',
  }));

  // 7. Real Activity Time Series
  const activitySeries = buildRealActivitySeries(targetTasks, targetFiles, dateRangeDays);

  return {
    spacesCount,
    tasksTotal,
    tasksCompleted,
    tasksPending,
    tasksCancelled,
    filesCount,
    filesBytes,
    vaultBytes,
    totalStorageBytes,
    plannedMinutes,
    completedMinutes,
    spaceAnalytics,
    priorityData,
    fileTypesData,
    activitySeries,
  };
}
