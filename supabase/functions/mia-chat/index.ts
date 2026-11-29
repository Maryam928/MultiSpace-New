/**
 * mia-chat — MIA (MultiSpace Intelligent Assistant) backend.
 *
 * POST (Authorization: Bearer <user JWT>)
 *   { action?: 'send', workspaceId, conversationId?, message, lang?: 'ar'|'en', timeZone?, fileIds?: uuid[] (max 3) }
 *       → { conversation, messages: [userMessage, assistantMessage] }
 *   { action: 'context', workspaceId, timeZone? } → { stats, text }  (exactly what MIA would see; no AI call)
 *   { action: 'status' }   → { configured, available, code? }      (no generation, no quota)
 *   { action: 'models' }   → { models: string[] }                  (chat models this key can use)
 *
 * Security
 *   - The user is verified from their JWT; ids from the body are only *requests*.
 *   - The space is read with the USER's client, so RLS (is_space_member) decides access.
 *   - The conversation must belong to this user AND this space.
 *   - Writes use the service role, only after the checks above.
 *   - Per-user rate limits; input size limits; provider errors mapped to safe codes.
 *   - Nothing is saved when the AI call fails.
 */
import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { getAdminClient, getUserClient, requireAuthUser } from '../_shared/supabase.ts';
import { AIError, getAIProvider, type ChatTurn } from '../_shared/ai/provider.ts';
import { listGeminiChatModels } from '../_shared/ai/gemini.ts';
import { buildSystemPrompt } from '../_shared/ai/personas.ts';
import { buildSpaceContext } from './context.ts';
import { FileError, loadAttachments, MAX_FILES } from './files.ts';

const MAX_BODY_BYTES = 16_000;
const MAX_MESSAGE_CHARS = 4000;
const HISTORY_MESSAGES = 20;
const HISTORY_CHARS = 12_000;
const PER_MINUTE = Number(Deno.env.get('MIA_MAX_PER_MINUTE') || 6);
const PER_DAY = Number(Deno.env.get('MIA_MAX_PER_DAY') || 150);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const AI_STATUS: Record<string, number> = {
  not_configured: 503,
  model_unavailable: 503,
  quota_exhausted: 429,
  provider_rate_limited: 429,
  blocked: 422,
  timeout: 504,
  network: 502,
  provider_error: 502,
};

function aiErrorResponse(err: AIError) {
  // Internal provider text is logged, never returned (it may name models/projects).
  console.error(`[mia-chat] AI error ${err.code}: ${err.message}`);
  const body: Record<string, unknown> = { error: 'AI request failed', code: err.code };
  if (err.retryAfterSec) body.retryAfter = err.retryAfterSec;
  return jsonResponse(body, AI_STATUS[err.code] || 502);
}

/** Reads the space AS THE USER (RLS decides). Returns null when they cannot open it. */
async function loadSpace(db: ReturnType<typeof getUserClient>, workspaceId: string) {
  const { data, error } = await db
    .from('workspaces')
    .select('id, name, description, type')
    .eq('id', workspaceId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

function titleFrom(message: string) {
  const t = message.replace(/\s+/g, ' ').trim();
  return (t.length > 60 ? `${t.slice(0, 57)}…` : t) || 'New conversation';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405, 'method_not_allowed');

  try {
    const user = await requireAuthUser(req);

    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return errorResponse('Request too large', 413, 'too_large');
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw || '{}');
    } catch {
      return errorResponse('Invalid JSON', 400, 'invalid_input');
    }
    const action = String(body.action || 'send');

    // ── status / models: no generation, no quota use ─────────────────────────
    if (action === 'status') {
      try {
        const provider = getAIProvider();
        const s = await provider.status();
        return jsonResponse({ configured: s.code !== 'not_configured', available: s.ok, code: s.code });
      } catch (err) {
        return jsonResponse({ configured: false, available: false, code: err instanceof AIError ? err.code : 'provider_error' });
      }
    }
    if (action === 'models') {
      try {
        return jsonResponse({ models: await listGeminiChatModels() });
      } catch (err) {
        if (err instanceof AIError) return aiErrorResponse(err);
        throw err;
      }
    }
    if (action === 'context') {
      const workspaceId = String(body.workspaceId || '');
      if (!UUID.test(workspaceId)) return errorResponse('Invalid space', 400, 'invalid_input');
      const db = getUserClient(req);
      const ws = await loadSpace(db, workspaceId);
      if (!ws) return errorResponse('Space not found', 404, 'space_not_found');
      const ctx = await buildSpaceContext(db, ws, { timeZone: body.timeZone as string });
      return jsonResponse(ctx);
    }
    if (action !== 'send') return errorResponse('Unknown action', 400, 'invalid_input');

    // ── validate input ───────────────────────────────────────────────────────
    const workspaceId = String(body.workspaceId || '');
    const conversationId = body.conversationId ? String(body.conversationId) : null;
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const lang = body.lang === 'ar' ? 'ar' : 'en';
    if (!UUID.test(workspaceId)) return errorResponse('Invalid space', 400, 'invalid_input');
    if (conversationId && !UUID.test(conversationId)) return errorResponse('Invalid conversation', 400, 'invalid_input');
    const rawFileIds = Array.isArray(body.fileIds) ? body.fileIds : [];
    const fileIds = [...new Set(rawFileIds.map(String))];
    if (fileIds.length > MAX_FILES) return errorResponse('Too many files', 400, 'too_many_files');
    if (fileIds.some((id) => !UUID.test(id))) return errorResponse('Invalid file', 400, 'invalid_input');
    if (!message) return errorResponse('Message is empty', 400, 'empty_message');
    if (message.length > MAX_MESSAGE_CHARS) return errorResponse('Message is too long', 413, 'message_too_long');

    const db = getUserClient(req);
    const admin = getAdminClient();

    // ── access: the user's own RLS decides whether they can open this space ──
    const ws = await loadSpace(db, workspaceId);
    if (!ws) return errorResponse('Space not found', 404, 'space_not_found');

    let conversation: Record<string, unknown> | null = null;
    if (conversationId) {
      const { data: conv } = await admin
        .from('mia_conversations')
        .select('*')
        .eq('id', conversationId)
        .eq('user_id', user.id)
        .eq('workspace_id', ws.id)
        .maybeSingle();
      if (!conv) return errorResponse('Conversation not found', 404, 'conversation_not_found');
      conversation = conv;
    }

    // ── per-user rate limit (successful user messages) ───────────────────────
    const minuteAgo = new Date(Date.now() - 60_000).toISOString();
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    const [{ count: perMin }, { count: perDay }] = await Promise.all([
      admin.from('mia_messages').select('id', { count: 'exact', head: true })
        .eq('user_id', user.id).eq('role', 'user').gte('created_at', minuteAgo),
      admin.from('mia_messages').select('id', { count: 'exact', head: true })
        .eq('user_id', user.id).eq('role', 'user').gte('created_at', dayAgo),
    ]);
    if ((perMin ?? 0) >= PER_MINUTE) {
      return jsonResponse({ error: 'Too many messages', code: 'rate_limited', retryAfter: 60 }, 429);
    }
    if ((perDay ?? 0) >= PER_DAY) {
      return jsonResponse({ error: 'Daily limit reached', code: 'daily_limit' }, 429);
    }

    // ── history (newest first until the budget is used, then back in order) ──
    let history: ChatTurn[] = [];
    if (conversation) {
      const { data: rows } = await admin
        .from('mia_messages')
        .select('role, content, attachments')
        .eq('conversation_id', conversation.id)
        .order('created_at', { ascending: false })
        .limit(HISTORY_MESSAGES);
      let used = 0;
      for (const r of rows || []) {
        if (used + r.content.length > HISTORY_CHARS) break;
        used += r.content.length;
        // Earlier attachments are named, not re-sent (keeps requests small and quota-friendly).
        const names = Array.isArray(r.attachments) ? r.attachments.map((a: { name: string }) => a.name) : [];
        const note = names.length
          ? `[The user attached these files to this message: ${names.join(', ')}. Their contents are not repeated here.]
`
          : '';
        history.unshift({ role: r.role as 'user' | 'assistant', content: note + r.content });
      }
      // Gemini expects the history to start with a user turn.
      while (history.length && history[0].role !== 'user') history = history.slice(1);
    }

    // ── context + AI call ────────────────────────────────────────────────────
    const { text: context } = await buildSpaceContext(db, ws, { timeZone: body.timeZone as string });
    const system = buildSystemPrompt({ type: ws.type, lang, context });

    let files: Awaited<ReturnType<typeof loadAttachments>>;
    try {
      files = await loadAttachments(db, admin, ws.id, fileIds);
    } catch (err) {
      if (err instanceof FileError) {
        const status = err.code === 'file_not_found' ? 404 : err.code === 'file_too_large' ? 413 : err.code === 'file_unsupported' ? 415 : 502;
        return jsonResponse({ error: 'File problem', code: err.code, fileName: err.fileName }, status);
      }
      throw err;
    }

    let answer: string;
    try {
      answer = (await getAIProvider().generate({ system, history, message, attachments: files.attachments })).text;
    } catch (err) {
      if (err instanceof AIError) return aiErrorResponse(err);
      throw err;
    }
    if (answer.length > 19_000) answer = `${answer.slice(0, 19_000)}…`;

    // ── persist (only after a successful answer) ─────────────────────────────
    if (!conversation) {
      const { data: created, error: cErr } = await admin
        .from('mia_conversations')
        .insert({ user_id: user.id, workspace_id: ws.id, title: titleFrom(message) })
        .select('*')
        .single();
      if (cErr || !created) throw new Error(cErr?.message || 'Could not create conversation');
      conversation = created;
    }

    const t0 = new Date();
    const t1 = new Date(t0.getTime() + 1);
    const { data: saved, error: mErr } = await admin
      .from('mia_messages')
      .insert([
        {
          conversation_id: conversation!.id,
          user_id: user.id,
          role: 'user',
          content: message,
          attachments: files.meta.length ? files.meta : null,
          created_at: t0.toISOString(),
        },
        { conversation_id: conversation!.id, user_id: user.id, role: 'assistant', content: answer, created_at: t1.toISOString() },
      ])
      .select('id, role, content, attachments, created_at');
    if (mErr) throw new Error(mErr.message);

    const { data: updated } = await admin
      .from('mia_conversations')
      .update({ last_message_at: t1.toISOString() })
      .eq('id', conversation!.id)
      .select('*')
      .single();

    return jsonResponse({
      conversation: updated || conversation,
      messages: (saved || []).sort((a, b) => a.created_at.localeCompare(b.created_at)),
    });
  } catch (err) {
    if (err instanceof Response) return err;
    console.error('[mia-chat] unexpected error', err);
    return errorResponse('Something went wrong', 500, 'server_error');
  }
});
