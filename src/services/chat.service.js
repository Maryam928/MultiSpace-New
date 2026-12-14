/** Private chat data access. Database policies and triggers remain authoritative. */
import { supabase } from '../lib/supabase';

const MESSAGE_COLUMNS = 'id, conversation_id, sender_id, body, client_message_id, created_at';
const CONVERSATION_COLUMNS = 'id, participant_a, participant_b, created_at, last_message_at, participant_a_last_read_at, participant_b_last_read_at';

function unavailable() {
  return { data: null, error: new Error('Supabase is not configured.') };
}

function chunks(values, size) {
  const result = [];
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size));
  return result;
}

export async function startDirectConversation(otherUserId) {
  if (!supabase) return unavailable();
  return supabase.rpc('start_direct_conversation', { p_other_user_id: otherUserId });
}

export async function markConversationRead(conversationId) {
  if (!supabase) return unavailable();
  return supabase.rpc('mark_conversation_read', { p_conversation_id: conversationId });
}

export async function getUnreadMessageCounts(userId) {
  if (!supabase || !userId) return unavailable();
  const { data: conversations, error } = await supabase
    .from('conversations')
    .select('id, participant_a, participant_b, participant_a_last_read_at, participant_b_last_read_at')
    .or(`participant_a.eq.${userId},participant_b.eq.${userId}`);
  if (error) return { data: null, error };

  const counts = {};
  for (let index = 0; index < (conversations ?? []).length; index += 8) {
    const batch = conversations.slice(index, index + 8);
    const results = await Promise.all(batch.map((conversation) => supabase
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('conversation_id', conversation.id)
      .neq('sender_id', userId)
      .gt('created_at', conversation.participant_a === userId
        ? conversation.participant_a_last_read_at
        : conversation.participant_b_last_read_at)));
    const failed = results.find((result) => result.error);
    if (failed) return { data: null, error: failed.error };
    results.forEach((result, resultIndex) => {
      counts[batch[resultIndex].id] = result.count ?? 0;
    });
  }
  return { data: counts, error: null };
}

export async function getRelatedProfiles(userIds) {
  if (!supabase || !Array.isArray(userIds) || userIds.length === 0 || userIds.length > 50) return unavailable();
  return supabase.rpc('get_related_profiles', { p_user_ids: userIds });
}

export async function inviteContactToWorkspace({ conversationId, workspaceId, recipientUserId, role, viewPermissions }) {
  if (!supabase) return unavailable();
  return supabase.rpc('invite_contact_to_workspace', {
    p_conversation_id: conversationId,
    p_workspace_id: workspaceId,
    p_recipient_user_id: recipientUserId,
    p_role: role,
    p_view_permissions: viewPermissions,
  });
}

export async function listConversationSpaceShares(conversationId) {
  if (!supabase || !conversationId) return unavailable();
  return supabase
    .from('conversation_space_shares')
    .select('id, conversation_id, workspace_id, invite_id, shared_by, recipient_user_id, workspace_name, role, invite_status, created_at, updated_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true });
}

export function subscribeToConversationSpaceShares(conversationId, onChange, onStatus) {
  if (!supabase || !conversationId) return () => {};
  const channel = supabase
    .channel(`private-space-shares-${conversationId}`)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'conversation_space_shares',
      filter: `conversation_id=eq.${conversationId}`,
    }, onChange)
    .subscribe((status) => onStatus?.(status));

  return () => { void supabase.removeChannel(channel); };
}

export async function hasAcceptedContact(userId, otherUserId) {
  if (!supabase || !userId || !otherUserId) return unavailable();
  return supabase
    .from('contact_requests')
    .select('id')
    .eq('status', 'accepted')
    .or(`and(from_user.eq.${userId},to_user.eq.${otherUserId}),and(from_user.eq.${otherUserId},to_user.eq.${userId})`)
    .limit(1)
    .maybeSingle();
}

export async function listConversations(userId) {
  if (!supabase || !userId) return unavailable();
  const { data: conversations, error } = await supabase
    .from('conversations')
    .select(CONVERSATION_COLUMNS)
    .or(`participant_a.eq.${userId},participant_b.eq.${userId}`)
    .order('last_message_at', { ascending: false, nullsFirst: false });
  if (error) return { data: null, error };
  if (!conversations?.length) return { data: [], error: null };

  const latestByConversation = new Map();
  for (const batch of chunks(conversations, 8)) {
    const results = await Promise.all(batch.map((conversation) => supabase
      .from('messages')
      .select(MESSAGE_COLUMNS)
      .eq('conversation_id', conversation.id)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle()));
    const failed = results.find((result) => result.error);
    if (failed) return { data: null, error: failed.error };
    results.forEach((result, index) => {
      if (result.data) latestByConversation.set(batch[index].id, result.data);
    });
  }

  const otherIds = [...new Set(conversations.map((conversation) => (
    conversation.participant_a === userId ? conversation.participant_b : conversation.participant_a
  )))];
  const profiles = new Map();
  for (const batch of chunks(otherIds, 50)) {
    const { data, error: profileError } = await supabase.rpc('get_related_profiles', { p_user_ids: batch });
    if (profileError) return { data: null, error: profileError };
    (data ?? []).forEach((profile) => profiles.set(profile.id, profile));
  }

  return {
    data: conversations.map((conversation) => {
      const otherUserId = conversation.participant_a === userId
        ? conversation.participant_b
        : conversation.participant_a;
      const latestMessage = latestByConversation.get(conversation.id) ?? null;
      const readAt = conversation.participant_a === userId
        ? conversation.participant_a_last_read_at
        : conversation.participant_b_last_read_at;
      return {
        ...conversation,
        otherUserId,
        profile: profiles.get(otherUserId) ?? null,
        latestMessage,
        unread: Boolean(
          latestMessage
          && latestMessage.sender_id !== userId
          && new Date(latestMessage.created_at).getTime() > new Date(readAt ?? 0).getTime()
        ),
      };
    }),
    error: null,
  };
}

export async function listMessages(conversationId) {
  if (!supabase || !conversationId) return unavailable();
  return supabase
    .from('messages')
    .select(MESSAGE_COLUMNS)
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
}

export async function sendMessage({ conversationId, senderId, body, clientMessageId }) {
  if (!supabase) return unavailable();
  const result = await supabase
    .from('messages')
    .insert({
      conversation_id: conversationId,
      sender_id: senderId,
      body,
      client_message_id: clientMessageId,
    })
    .select(MESSAGE_COLUMNS)
    .single();

  if (!result.error) return result;

  // A response can be lost after the insert commits. On retry, the unique
  // sender/client ID turns that retry into retrieval of the committed row.
  if (result.error.code === '23505') {
    const recovered = await supabase
      .from('messages')
      .select(MESSAGE_COLUMNS)
      .eq('conversation_id', conversationId)
      .eq('sender_id', senderId)
      .eq('client_message_id', clientMessageId)
      .maybeSingle();
    if (recovered.data) return recovered;
  }
  return result;
}

export function subscribeToConversationMessages(conversationId, onInsert, onStatus) {
  if (!supabase || !conversationId) return () => {};
  const channel = supabase
    .channel(`private-chat-${conversationId}`)
    .on('postgres_changes', {
      event: 'INSERT',
      schema: 'public',
      table: 'messages',
      filter: `conversation_id=eq.${conversationId}`,
    }, (payload) => onInsert(payload.new))
    .subscribe((status) => onStatus?.(status));

  return () => { void supabase.removeChannel(channel); };
}

export function subscribeToIncomingMessages(userId, onInsert, onStatus) {
  if (!supabase || !userId) return () => {};
  const channel = supabase
    .channel(`private-chat-notifications-${userId}`)
    .on('postgres_changes', {
      event: 'INSERT',
      schema: 'public',
      table: 'messages',
    }, (payload) => {
      if (payload.new?.sender_id !== userId) onInsert?.(payload.new);
    })
    .subscribe((status) => onStatus?.(status));

  return () => { void supabase.removeChannel(channel); };
}
