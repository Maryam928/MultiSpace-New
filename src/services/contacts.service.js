/**
 * Contacts feature data access. Discovery and all writes use Phase 1 RPCs;
 * relationship reads use the contact_requests table under its participant RLS.
 */
import { supabase } from '../lib/supabase';

const REQUEST_COLUMNS = 'id, from_user, to_user, status, message, created_at, responded_at';

function unavailable() {
  return { data: null, error: new Error('Supabase is not configured.') };
}

export async function searchUsers(query) {
  const normalized = String(query ?? '').trim();
  if (normalized.length < 3 || normalized.length > 80) return { data: [], error: null };
  if (!supabase) return unavailable();
  return supabase.rpc('search_users', { p_query: normalized });
}

export async function listContactRequests(userId) {
  if (!supabase || !userId) return unavailable();
  return supabase
    .from('contact_requests')
    .select(REQUEST_COLUMNS)
    .or(`from_user.eq.${userId},to_user.eq.${userId}`)
    .in('status', ['pending', 'accepted'])
    .order('created_at', { ascending: false });
}

export function subscribeToContactRequests(userId, onChange, onStatus) {
  if (!supabase || !userId) return () => {};
  const channel = supabase
    .channel(`private-contact-requests-${userId}`)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'contact_requests',
    }, (payload) => {
      const row = payload.new?.from_user ? payload.new : payload.old;
      if (row?.from_user === userId || row?.to_user === userId) onChange?.(payload);
    })
    .subscribe((status) => onStatus?.(status));

  return () => { void supabase.removeChannel(channel); };
}

export async function getContactProfiles(userIds) {
  if (!supabase) return unavailable();
  const uniqueIds = [...new Set((userIds ?? []).filter(Boolean))];
  if (uniqueIds.length === 0) return { data: [], error: null };

  const profiles = [];
  for (let index = 0; index < uniqueIds.length; index += 50) {
    const { data, error } = await supabase.rpc('get_related_profiles', {
      p_user_ids: uniqueIds.slice(index, index + 50),
    });
    if (error) return { data: null, error };
    profiles.push(...(data ?? []));
  }
  return { data: profiles, error: null };
}

export async function sendContactRequest(toUserId) {
  if (!supabase) return unavailable();
  return supabase.rpc('send_contact_request', {
    p_to_user_id: toUserId,
    p_message: null,
  });
}

export async function respondToContactRequest(requestId, accept) {
  if (!supabase) return unavailable();
  return supabase.rpc('respond_contact_request', {
    p_request_id: requestId,
    p_accept: accept,
  });
}

export async function cancelContactRequest(requestId) {
  if (!supabase) return unavailable();
  return supabase.rpc('cancel_contact_request', { p_request_id: requestId });
}

export async function removeContact(otherUserId) {
  if (!supabase) return unavailable();
  return supabase.rpc('remove_contact', { p_other_user_id: otherUserId });
}
