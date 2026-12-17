// E-mails a copy of a Contact-us message to the site inbox.
//
// The browser first saves the message with the submit_contact_message() RPC, then
// calls this function with the new id. The function reads the row with the service
// role, sends it ONCE (rows already stamped notified_at are skipped), then stamps it.
// Anyone holding an id can at most trigger the one e-mail that row was going to get.
//
// Secrets (set in the dashboard → Edge Functions → Secrets, never in code):
//   CONTACT_SMTP_USER  the sending Gmail address
//   CONTACT_SMTP_PASS  its 16-letter app password
//   CONTACT_TO         optional; where to deliver (defaults to CONTACT_SMTP_USER)
// Port 465 (SSL) is used because hosted Edge Functions block outbound port 587.
import nodemailer from 'npm:nodemailer@6.9.16';
import { corsHeaders, errorResponse, jsonResponse } from '../_shared/cors.ts';
import { getAdminClient } from '../_shared/supabase.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 405);

  try {
    const { id } = await req.json().catch(() => ({}));
    if (typeof id !== 'string' || !UUID_RE.test(id)) return errorResponse('Invalid id', 400, 'invalid_id');

    const user = Deno.env.get('CONTACT_SMTP_USER');
    const pass = Deno.env.get('CONTACT_SMTP_PASS');
    const to = Deno.env.get('CONTACT_TO') || user;
    if (!user || !pass || !to) return errorResponse('Mail is not configured', 503, 'not_configured');

    const admin = getAdminClient();
    const { data: row, error } = await admin
      .from('contact_messages')
      .select('id, name, email, message, lang, user_id, created_at, notified_at')
      .eq('id', id)
      .maybeSingle();
    if (error) return errorResponse('Lookup failed', 500);
    if (!row) return errorResponse('Not found', 404, 'not_found');
    if (row.notified_at) return jsonResponse({ sent: false, already: true });

    // Claim the row first so two parallel calls cannot both send.
    const { data: claimed } = await admin
      .from('contact_messages')
      .update({ notified_at: new Date().toISOString() })
      .eq('id', id)
      .is('notified_at', null)
      .select('id');
    if (!claimed?.length) return jsonResponse({ sent: false, already: true });

    const transport = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass },
    });

    const when = new Date(row.created_at).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' });
    const html = `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:15px;line-height:1.8;color:#1c1830">
  <h2 style="margin:0 0 12px;color:#563abd">رسالة جديدة من صفحة التواصل</h2>
  <p style="margin:0"><b>الاسم:</b> ${esc(row.name)}</p>
  <p style="margin:0"><b>البريد:</b> <a href="mailto:${esc(row.email)}">${esc(row.email)}</a></p>
  <p style="margin:0"><b>الوقت:</b> ${esc(when)}</p>
  <p style="margin:0 0 12px"><b>حساب على الموقع:</b> ${row.user_id ? 'نعم' : 'لا (زائر)'}</p>
  <div style="white-space:pre-wrap;background:#f4f2fa;border:1px solid #e6e2f3;border-radius:12px;padding:14px">${esc(row.message)}</div>
  <p style="margin:12px 0 0;color:#7a7590;font-size:13px">للرد، اضغط «رد» في بريدك وهيروح للمرسل مباشرة.</p>
</div>`;

    try {
      await transport.sendMail({
        from: { name: 'MultiSpace', address: user },
        to,
        replyTo: { name: row.name, address: row.email },
        subject: `رسالة تواصل جديدة من ${row.name}`.slice(0, 150),
        text: `الاسم: ${row.name}\nالبريد: ${row.email}\nالوقت: ${when}\n\n${row.message}`,
        html,
      });
    } catch (_e) {
      // Release the claim so a later retry can send it; the message itself stays saved.
      await admin.from('contact_messages').update({ notified_at: null }).eq('id', id);
      return errorResponse('Sending failed', 502, 'send_failed');
    }
    return jsonResponse({ sent: true });
  } catch (err) {
    if (err instanceof Response) return err;
    return errorResponse('Contact notification failed', 500);
  }
});
