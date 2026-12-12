/**
 * MIA (MultiSpace Intelligent Assistant) service.
 * Reads go straight to Supabase (RLS limits them to the user's own conversations in spaces
 * they can open). Sending a message goes through the `mia-chat` Edge Function, which holds
 * the AI key and writes the messages. The browser never talks to the AI provider.
 */
import { supabase } from '../lib/supabase';
import { getHiddenIds } from './hiddenItems.service';

export const MIA_MAX_MESSAGE = 4000;
export const MIA_MAX_FILES = 3;
export const MIA_MAX_FILE_BYTES = 10 * 1024 * 1024;

const MIA_FILE_EXT = new Set([
  'pdf', 'png', 'jpg', 'jpeg', 'webp', 'docx',
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'svg', 'xml', 'html', 'css', 'js', 'jsx', 'ts', 'tsx',
  'py', 'java', 'c', 'cpp', 'h', 'cs', 'go', 'rs', 'php', 'rb', 'sql', 'yml', 'yaml', 'sh', 'kt', 'swift',
]);

/** Same rules as the server: which files MIA can read when attached. */
export function miaCanReadFile(file) {
  const ext = String(file?.file_name || '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  return MIA_FILE_EXT.has(ext) && Number(file?.file_size || 0) <= MIA_MAX_FILE_BYTES;
}

/** The browser's IANA time zone (e.g. "Africa/Cairo"); the server validates it. */
function timeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Turns an Edge Function failure into an Error with a stable `code` (see i18n `mia.err.*`). */
async function toMiaError(error) {
  const err = new Error(error?.message || 'Request failed');
  err.code = 'generic';
  const status = error?.context?.status;
  if (status === 404) err.code = 'not_deployed';
  try {
    const body = await error?.context?.json?.();
    if (body?.code) {
      // A 404 from our own function carries its own code (space/conversation not found).
      err.code = body.code;
      if (body.retryAfter) err.retryAfter = body.retryAfter;
      if (body.fileName) err.fileName = body.fileName;
    }
  } catch {
    /* not JSON */
  }
  if (error?.name === 'FunctionsFetchError') err.code = 'network';
  return err;
}

/** Pseudo space id for MIA's "All spaces" mode (conversations saved with workspace_id NULL). */
export const MIA_ALL_SPACES = 'all';

export async function listConversations(workspaceId) {
  let query = supabase
    .from('mia_conversations')
    .select('id, title, last_message_at, created_at');
  query = workspaceId === MIA_ALL_SPACES ? query.is('workspace_id', null) : query.eq('workspace_id', workspaceId);
  const { data, error } = await query
    .order('last_message_at', { ascending: false })
    .limit(50);
  return { data: data || [], error };
}

export async function listMessages(conversationId) {
  const { data, error } = await supabase
    .from('mia_messages')
    .select('id, role, content, attachments, created_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true })
    .limit(200);
  return { data: data || [], error };
}

export async function deleteConversation(conversationId) {
  const { error } = await supabase.from('mia_conversations').delete().eq('id', conversationId);
  return { error };
}

/** Sends one message. Returns { data: { conversation, messages }, error }. */
export async function sendMiaMessage({ workspaceId, conversationId, message, lang, fileIds = [] }) {
  const { data, error } = await supabase.functions.invoke('mia-chat', {
    body: {
      action: 'send',
      workspaceId,
      conversationId: conversationId || undefined,
      message,
      lang,
      timeZone: timeZone(),
      fileIds: fileIds.length ? fileIds : undefined,
    },
  });
  if (error) return { data: null, error: await toMiaError(error) };
  return { data, error: null };
}

/** Cheap availability check (no AI generation). */
export async function getMiaStatus() {
  const { data, error } = await supabase.functions.invoke('mia-chat', { body: { action: 'status' } });
  if (error) return { data: null, error: await toMiaError(error) };
  return { data, error: null };
}

/** Exactly what MIA can read in this space (counts + the text it receives). No AI call. */
export async function getMiaContext(workspaceId) {
  const { data, error } = await supabase.functions.invoke('mia-chat', {
    body: { action: 'context', workspaceId, timeZone: timeZone() },
  });
  if (error) return { data: null, error: await toMiaError(error) };
  return { data, error: null };
}

/** Files of this space (RLS: only spaces the user can open), minus ones the user moved to Trash. */
export async function listSpaceFilesForMia(workspaceId) {
  let query = supabase
    .from('files')
    .select('id, title, file_name, mime_type, file_size, created_at');
  // "All spaces": files from every space the user can open (RLS).
  if (workspaceId !== MIA_ALL_SPACES) query = query.eq('workspace_id', workspaceId);
  const { data, error } = await query
    .order('created_at', { ascending: false })
    .limit(100);
  const trashed = getHiddenIds('file');
  return { data: (data || []).filter((f) => !trashed.has(f.id)), error };
}
