import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { getAdminClient, requireAuthUser } from '../_shared/supabase.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const user = await requireAuthUser(req);
    const { action, accountId, appId } = await req.json();
    const admin = getAdminClient();

    if (action === 'list') {
      const { data, error } = await admin
        .from('connected_accounts')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error) return errorResponse(error.message, 500);
      return jsonResponse({ accounts: data || [] });
    }

    if (action === 'disconnect') {
      let query = admin.from('connected_accounts').delete().eq('user_id', user.id);
      if (accountId) query = query.eq('id', accountId);
      else if (appId) query = query.eq('app_id', appId);
      else return errorResponse('accountId or appId required', 400);

      const { error } = await query;
      if (error) return errorResponse(error.message, 500);
      return jsonResponse({ disconnected: true });
    }

    return errorResponse('Unknown action', 400);
  } catch (err) {
    if (err instanceof Response) return err;
    return errorResponse(err instanceof Error ? err.message : 'Account management failed', 500);
  }
});
