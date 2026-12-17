-- =============================================================================
-- Contact form ("Contact us").
--
-- * public.contact_messages keeps every message, so nothing is lost if the
--   e-mail notification fails. RLS is ON with NO policies: browsers can never
--   read, change or delete rows. Only the owner (dashboard / service role) reads.
-- * public.submit_contact_message(name, email, message) is the ONLY way in. It is
--   callable by visitors (anon) and signed-in people, validates the input and
--   rate-limits: max 3 messages per e-mail address per hour, max 5 per signed-in
--   account per hour, and max 60 messages per hour for the whole site.
-- * The "contact-notify" Edge Function e-mails a copy to the site address and
--   stamps notified_at (service role only).
-- =============================================================================

create table if not exists public.contact_messages (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users (id) on delete set null,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  email       text not null check (char_length(email) between 3 and 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  message     text not null check (char_length(btrim(message)) between 10 and 4000),
  lang        text not null default 'ar' check (lang in ('ar', 'en')),
  created_at  timestamptz not null default now(),
  notified_at timestamptz
);

comment on table public.contact_messages is
  'Messages sent from the Contact us page. RLS on, no client policies; insert only via submit_contact_message().';

create index if not exists idx_contact_messages_created on public.contact_messages (created_at desc);
create index if not exists idx_contact_messages_email_created on public.contact_messages (lower(email), created_at desc);

alter table public.contact_messages enable row level security;
-- Deliberately no policies: no direct client access of any kind.
revoke all on public.contact_messages from anon, authenticated;

create or replace function public.submit_contact_message(
  p_name text,
  p_email text,
  p_message text,
  p_lang text default 'ar'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name    text := btrim(coalesce(p_name, ''));
  v_email   text := lower(btrim(coalesce(p_email, '')));
  v_message text := btrim(coalesce(p_message, ''));
  v_lang    text := case when p_lang = 'en' then 'en' else 'ar' end;
  v_uid     uuid := auth.uid();
  v_id      uuid;
begin
  if char_length(v_name) < 1 or char_length(v_name) > 80 then
    raise exception 'contact_invalid_name' using errcode = '22023';
  end if;
  if char_length(v_email) > 254 or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'contact_invalid_email' using errcode = '22023';
  end if;
  if char_length(v_message) < 10 or char_length(v_message) > 4000 then
    raise exception 'contact_invalid_message' using errcode = '22023';
  end if;

  -- Rate limits (one hour window).
  if (select count(*) from public.contact_messages
       where lower(email) = v_email and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'contact_rate_limited' using errcode = 'P0001';
  end if;
  if v_uid is not null and (select count(*) from public.contact_messages
       where user_id = v_uid and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'contact_rate_limited' using errcode = 'P0001';
  end if;
  if (select count(*) from public.contact_messages
       where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'contact_rate_limited' using errcode = 'P0001';
  end if;

  insert into public.contact_messages (user_id, name, email, message, lang)
  values (v_uid, v_name, v_email, v_message, v_lang)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.submit_contact_message(text, text, text, text) from public;
grant execute on function public.submit_contact_message(text, text, text, text) to anon, authenticated;
