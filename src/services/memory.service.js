/**
 * MIA Personal Memory — client side.
 * Everything goes through RPCs; the database enforces consent, ownership (RLS)
 * and append-only events. Clients can only read their own rows.
 */
import { supabase } from '../lib/supabase';

export const MEMORY_CONSENT_VERSION = 'mia-personal-memory-v1';

/** Approved consent text (exact wording, v1). */
export const MEMORY_CONSENT_TEXT_AR = {
  title: 'ذاكرة MIA الشخصية',
  intro: 'ذاكرة MIA بتساعد في الاحتفاظ بتاريخ نشاطك ومراجعة تطورك بمرور الوقت عبر مساحاتك المختلفة.',
  recorded: 'عند التفعيل، ممكن تسجل أحداث زي إنشاء المهام وإكمالها، جلسات التركيز، وتطور المشاريع. مش بتخزن محتويات ملفاتك أو الكود نفسه.',
  points: [
    'ذاكرتك خاصة بيك، ومش بتظهر لباقي أعضاء المساحات المشتركة.',
    'ممكن إيقاف التسجيل مؤقتًا أو مسح أجزاء من تاريخك في أي وقت.',
    'لو صلاحية الوصول لمساحة مشتركة راحت، تفاصيل أنشطة الأعضاء الآخرين بتتشال من ذاكرتك.',
    'التاريخ السابق لتفعيل الذاكرة مش هيكون متاحًا بالكامل؛ ممكن استيراد بعض البيانات القديمة مع توضيح أي نقص فيها.',
  ],
  agreement: 'التفعيل معناه الموافقة على تسجيل الأحداث الموضحة واستخدامها لتقديم إجابات وتحليلات شخصية داخل MIA.',
  button: 'تفعيل ذاكرة MIA',
};

/** Same consent (v1), for the English interface. */
export const MEMORY_CONSENT_TEXT_EN = {
  title: 'MIA Personal Memory',
  intro: 'MIA memory keeps a history of your activity so you can review how your work develops over time across your spaces.',
  recorded: 'When it is on, it may record events such as creating and completing tasks, focus sessions and project progress. It never stores the contents of your files or your code.',
  points: [
    'Your memory is private to you and is not shown to other members of shared spaces.',
    'You can pause recording or delete parts of your history at any time.',
    'If you lose access to a shared space, details of other members’ activity are removed from your memory.',
    'History from before you turn memory on is not fully available; some older data can be imported, with any gaps shown.',
  ],
  agreement: 'By turning it on, you agree to the recording of the events above and their use for personal answers and analysis inside MIA.',
  button: 'Turn on MIA memory',
};

const notConfigured =() => ({ data: null, error: new Error('Supabase client is not configured') });

/** Current settings row, or null when the user never consented. */
export async function getMemorySettings(userId) {
  if (!supabase || !userId) return { data: null, error: null };
  const { data, error } = await supabase
    .from('memory_settings')
    .select('status, consent_version, consented_at, paused_at, resumed_at, last_import_at')
    .eq('user_id', userId)
    .maybeSingle();
  return { data: data || null, error };
}

/** Counts of the user's own events, split by origin. */
export async function getMemoryStats() {
  if (!supabase) return { data: { captured: 0, imported: 0 }, error: null };
  const [captured, imported] = await Promise.all([
    supabase.from('memory_events').select('id', { count: 'exact', head: true }).eq('source', 'captured'),
    supabase.from('memory_events').select('id', { count: 'exact', head: true }).eq('source', 'imported'),
  ]);
  return {
    data: { captured: captured.count || 0, imported: imported.count || 0 },
    error: captured.error || imported.error || null,
  };
}

async function rpc(name, args) {
  if (!supabase) return notConfigured();
  const { data, error } = await supabase.rpc(name, args);
  return { data, error };
}

export const enableMemory = () => rpc('memory_enable', { p_consent_version: MEMORY_CONSENT_VERSION });
export const pauseMemory = () => rpc('memory_pause');
export const resumeMemory = () => rpc('memory_resume');
export const importMemoryHistory = () => rpc('memory_import_history');

/** Bounded summary of the caller's own memory (same one MIA receives). */
export function getMemorySummary(months = 6) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return rpc('memory_summary', { p_months: months, p_tz: tz });
}

/** When / how the user works (own memory only). */
export function getWorkPatterns(months = 3) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return rpc('memory_work_patterns', { p_months: months, p_tz: tz });
}

/** On-demand project ideas from MIA, built from the user's own memory (one AI call). */
export async function getMiaIdeas(lang) {
  if (!supabase) return notConfigured();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const { data, error } = await supabase.functions.invoke('mia-chat', { body: { action: 'ideas', lang, timeZone: tz } });
  if (!error) return { data, error: null };
  let code = error?.context?.status === 404 ? 'not_deployed' : 'generic';
  try {
    const body = await error?.context?.json?.();
    if (body?.code) code = body.code;
  } catch { /* not JSON */ }
  const err = new Error(error.message || 'Request failed');
  err.code = code;
  return { data: null, error: err };
}

/** Forget the caller's own events. All arguments optional; none = everything. */
export function forgetMemory({ from = null, to = null, workspaceId = null } = {}) {
  return rpc('memory_forget', { p_from: from, p_to: to, p_workspace_id: workspaceId });
}
