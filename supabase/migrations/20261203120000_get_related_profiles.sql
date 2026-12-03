-- =============================================================================
-- MultiSpace: bounded safe profile lookup for related users
-- =============================================================================
-- Exposes only id, display_name, and avatar_url for IDs related to auth.uid()
-- by an accepted/pending contact request or an existing direct conversation.
-- Existing profiles RLS policies are intentionally unchanged.

begin;

create or replace function public.get_related_profiles(p_user_ids uuid[])
returns table (
  id           uuid,
  display_name text,
  avatar_url   text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_requester uuid := (select auth.uid());
begin
  if v_requester is null then
    raise exception 'Authentication required'
      using errcode = '42501';
  end if;

  if p_user_ids is null or pg_catalog.cardinality(p_user_ids) = 0 then
    raise exception 'A non-empty user ID array is required'
      using errcode = '22023';
  end if;

  if pg_catalog.cardinality(p_user_ids) > 50 then
    raise exception 'At most 50 user IDs may be requested'
      using errcode = '22023';
  end if;

  return query
    select p.id, p.display_name, p.avatar_url
    from public.profiles as p
    join (
      select distinct requested.user_id
      from pg_catalog.unnest(p_user_ids) as requested(user_id)
      where requested.user_id is not null
        and requested.user_id <> v_requester
    ) as requested on requested.user_id = p.id
    where p.id <> v_requester
      and (
        exists (
          select 1
          from public.contact_requests as cr
          where cr.status in ('pending', 'accepted')
            and (
              (cr.from_user = v_requester and cr.to_user = p.id)
              or (cr.from_user = p.id and cr.to_user = v_requester)
            )
        )
        or exists (
          select 1
          from public.conversations as c
          where (c.participant_a = v_requester and c.participant_b = p.id)
             or (c.participant_a = p.id and c.participant_b = v_requester)
        )
      );
end;
$$;

comment on function public.get_related_profiles(uuid[]) is
  'Returns only safe profile fields for up to 50 explicitly requested users related by a pending/accepted contact request or existing direct conversation.';

revoke all on function public.get_related_profiles(uuid[])
  from public, anon, authenticated;
grant execute on function public.get_related_profiles(uuid[])
  to authenticated;

commit;
