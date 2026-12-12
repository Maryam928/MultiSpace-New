-- =============================================================================
-- MultiSpace · MIA "For you" — work-pattern summary of the caller's own memory
-- -----------------------------------------------------------------------------
-- DEPENDS ON: 20261212120000_mia_personal_memory.sql.
-- Read-only, bounded (fixed buckets + max 20 titles). No tables, no workers.
--
-- public.memory_work_patterns(p_months, p_tz, p_now) → jsonb:
--   by_hour / by_weekday : WHEN the user works — only completions the user made
--                          themselves (task.completed with actor = the user; exact
--                          times) and the user's own focus sessions. Imported
--                          completions are excluded here: their time may be approximate.
--   sessions             : focus sessions by length, and how many ran to the end.
--   sizes                : own completed tasks by estimate size + median duration.
--   recent_titles        : up to 20 titles of the user's own recently completed tasks
--                          (used only when the user asks MIA for ideas).
--   spaces               : where the user completes things (labels only).
-- Scope: security invoker + RLS + explicit owner filter → only auth.uid()'s memory.
-- =============================================================================

begin;

create or replace function public.memory_work_patterns(
  p_months int default 3,
  p_tz     text default 'UTC',
  p_now    timestamptz default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_months int := least(greatest(coalesce(p_months, 3), 1), 12);
  v_tz     text := 'UTC';
  v_to     timestamptz := coalesce(p_now, now());
  v_from   timestamptz;
  v_out    jsonb;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_tz is not null and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_tz) then
    v_tz := p_tz;
  end if;
  if not exists (select 1 from public.memory_settings s where s.user_id = v_uid) then
    return jsonb_build_object('enabled', false);
  end if;

  v_from := v_to - make_interval(months => v_months);

  with ev as (
    select e.*
    from public.memory_events e
    where e.owner_user_id = v_uid
      and e.about_self
      and e.occurred_at >= v_from
      and e.occurred_at <= v_to
  ),
  done_by_me as (   -- exact-time completions made by the user
    select ev.occurred_at at time zone v_tz as local_at
    from ev
    where ev.event_type = 'task.completed' and ev.actor_user_id = v_uid
  ),
  foc as (
    select coalesce((ev.snapshot ->> 'started_at')::timestamptz, ev.occurred_at) at time zone v_tz as local_at,
           coalesce((ev.snapshot ->> 'elapsed_seconds')::numeric, 0) as secs,
           ev.snapshot ->> 'ended_reason' as reason
    from ev
    where ev.event_type = 'focus.session_recorded'
  ),
  sized as (
    select coalesce((ev.snapshot ->> 'original_estimate')::numeric, (ev.snapshot ->> 'estimate')::numeric) as est,
           extract(epoch from ev.occurred_at - (ev.snapshot ->> 'created_at')::timestamptz) / 3600 as hours
    from ev
    where ev.event_type in ('task.completed', 'task.completion_observed')
  ),
  sized_b as (
    select case when est is null or est <= 0 then null
                when est <= 30 then 's<=30'
                when est <= 60 then 'm31-60'
                when est <= 120 then 'l61-120'
                else 'xl>120' end as bucket,
           hours
    from sized
  )
  select jsonb_build_object(
    'enabled', true,
    'window', jsonb_build_object('months', v_months, 'from', v_from, 'to', v_to, 'time_zone', v_tz),
    'totals', jsonb_build_object(
      'completions_by_me', (select count(*) from done_by_me),
      'focus_sessions', (select count(*) from foc),
      'focus_minutes', (select coalesce(round(sum(secs) / 60), 0)::int from foc)
    ),
    'by_hour', (
      select jsonb_agg(jsonb_build_object(
               'hour', h.h,
               'completions', (select count(*) from done_by_me d where extract(hour from d.local_at) = h.h),
               'focus_minutes', (select coalesce(round(sum(f.secs) / 60), 0)::int from foc f where extract(hour from f.local_at) = h.h))
             order by h.h)
      from generate_series(0, 23) as h(h)
    ),
    'by_weekday', (   -- ISO: 1 = Monday … 7 = Sunday
      select jsonb_agg(jsonb_build_object(
               'dow', d.d,
               'completions', (select count(*) from done_by_me x where extract(isodow from x.local_at) = d.d),
               'focus_minutes', (select coalesce(round(sum(f.secs) / 60), 0)::int from foc f where extract(isodow from f.local_at) = d.d))
             order by d.d)
      from generate_series(1, 7) as d(d)
    ),
    'sessions', (
      select coalesce(jsonb_agg(jsonb_build_object('bucket', b.bucket, 'sessions', b.n, 'finished', b.fin) order by b.ord), '[]'::jsonb)
      from (
        select case when secs < 900 then '<15' when secs < 1800 then '15-29' when secs < 3000 then '30-49' else '50+' end as bucket,
               min(case when secs < 900 then 1 when secs < 1800 then 2 when secs < 3000 then 3 else 4 end) as ord,
               count(*) as n,
               count(*) filter (where reason = 'completed') as fin
        from foc
        group by 1
      ) b
    ),
    'sizes', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'bucket', s.bucket, 'tasks', s.n, 'median_hours', s.med) order by s.bucket), '[]'::jsonb)
      from (
        select bucket, count(*) as n,
               round((percentile_cont(0.5) within group (order by hours)
                      filter (where hours is not null and hours >= 0))::numeric, 1) as med
        from sized_b
        where bucket is not null
        group by bucket
      ) s
    ),
    'recent_titles', (
      select coalesce(jsonb_agg(t.title order by t.at desc), '[]'::jsonb)
      from (
        select left(ev.snapshot ->> 'title', 80) as title, max(ev.occurred_at) as at
        from ev
        where ev.event_type in ('task.completed', 'task.completion_observed') and ev.snapshot ? 'title'
        group by 1
        order by max(ev.occurred_at) desc
        limit 20
      ) t
    ),
    'spaces', (
      select coalesce(jsonb_agg(jsonb_build_object('label', s.label, 'completions', s.n) order by s.n desc), '[]'::jsonb)
      from (
        select (array_agg(ev.workspace_label order by ev.occurred_at desc))[1] as label, count(*) as n
        from ev
        where ev.event_type in ('task.completed', 'task.completion_observed') and ev.workspace_id is not null
        group by ev.workspace_id
        order by count(*) desc
        limit 6
      ) s
    )
  ) into v_out;

  return v_out;
end;
$$;

revoke all on function public.memory_work_patterns(int, text, timestamptz) from public, anon;
grant execute on function public.memory_work_patterns(int, text, timestamptz) to authenticated;

commit;
