-- =============================================================================
-- MultiSpace · MIA Memory Analysis — bounded summary of the caller's own memory
-- -----------------------------------------------------------------------------
-- DEPENDS ON: 20261212120000_mia_personal_memory.sql (memory_events / settings).
-- Read-only. No new tables, no workers, no background jobs.
--
-- public.memory_summary(p_months, p_tz, p_now) returns ONE small jsonb document
-- (fixed-size lists, max 24 months) that mia-chat sends to the model instead of
-- raw events. Rules:
--   * security invoker + RLS + an explicit owner filter: only auth.uid()'s rows.
--   * Imported history (task.completion_observed) is counted separately from
--     events captured after activation. Focus data only exists since activation.
--   * Sufficiency flags are computed here so the app never shows trends that the
--     data cannot support.
-- =============================================================================

begin;

create or replace function public.memory_summary(
  p_months int default 6,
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
  v_uid      uuid := (select auth.uid());
  v_months   int := least(greatest(coalesce(p_months, 6), 1), 24);
  v_tz       text := 'UTC';
  v_to       timestamptz := coalesce(p_now, now());
  v_from     timestamptz;
  v_mid      timestamptz;
  v_settings public.memory_settings%rowtype;
  v_out      jsonb;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_tz is not null and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_tz) then
    v_tz := p_tz;
  end if;

  select * into v_settings from public.memory_settings s where s.user_id = v_uid;
  if not found then
    return jsonb_build_object('enabled', false);
  end if;

  v_from := (date_trunc('month', v_to at time zone v_tz) - make_interval(months => v_months - 1)) at time zone v_tz;
  v_mid  := v_from + (v_to - v_from) / 2;

  with ev as (
    select e.id, e.event_type, e.source, e.occurred_at, e.workspace_id, e.workspace_label,
           e.entity_id, e.about_self, e.redacted, e.snapshot,
           (e.occurred_at at time zone v_tz) as local_at
    from public.memory_events e
    where e.owner_user_id = v_uid
      and e.occurred_at >= v_from
      and e.occurred_at <= v_to
  ),
  months as (
    select gs as m
    from generate_series(date_trunc('month', v_from at time zone v_tz),
                         date_trunc('month', v_to at time zone v_tz),
                         interval '1 month') gs
  ),
  monthly as (
    select to_char(m.m, 'YYYY-MM') as month,
           count(ev.id) filter (where ev.event_type = 'task.created') as created,
           count(ev.id) filter (where ev.event_type = 'task.completed') as completed,
           count(ev.id) filter (where ev.event_type = 'task.completion_observed') as observed,
           count(ev.id) filter (where ev.event_type = 'focus.session_recorded') as focus_sessions,
           coalesce(round(sum((ev.snapshot ->> 'elapsed_seconds')::numeric)
                          filter (where ev.event_type = 'focus.session_recorded') / 60), 0)::int as focus_minutes,
           count(ev.id) filter (where ev.source = 'captured'
                                  and ev.event_type not in ('memory.enabled', 'memory.paused', 'memory.resumed')) as captured_events
    from months m
    left join ev on date_trunc('month', ev.local_at) = m.m
    group by m.m
  ),
  spaces as (
    select ev.workspace_id,
           (array_agg(ev.workspace_label order by ev.occurred_at desc))[1] as label,
           bool_or(ev.redacted) as access_lost,
           count(*) filter (where ev.event_type = 'task.created') as created,
           count(*) filter (where ev.event_type = 'task.completed') as completed,
           count(*) filter (where ev.event_type = 'task.completion_observed') as observed,
           coalesce(round(sum((ev.snapshot ->> 'elapsed_seconds')::numeric)
                          filter (where ev.event_type = 'focus.session_recorded') / 60), 0)::int as focus_minutes,
           max(ev.occurred_at) as last_at,
           count(*) as activity
    from ev
    where ev.workspace_id is not null
    group by ev.workspace_id
    order by count(*) desc
    limit 8
  ),
  comp as (
    select ev.*,
           (ev.snapshot ->> 'priority')::int as priority,
           extract(epoch from ev.occurred_at - (ev.snapshot ->> 'created_at')::timestamptz) / 3600 as hours,
           (ev.snapshot ->> 'deadline')::timestamptz as deadline
    from ev
    where ev.event_type in ('task.completed', 'task.completion_observed')
  ),
  cycle as (
    select c.priority,
           count(*) filter (where c.occurred_at < v_mid) as early_n,
           round((percentile_cont(0.5) within group (order by c.hours)
                  filter (where c.occurred_at < v_mid))::numeric, 1) as early_median_h,
           count(*) filter (where c.occurred_at >= v_mid) as late_n,
           round((percentile_cont(0.5) within group (order by c.hours)
                  filter (where c.occurred_at >= v_mid))::numeric, 1) as late_median_h
    from comp c
    where c.hours is not null and c.hours >= 0 and c.priority is not null
    group by c.priority
  ),
  est as (
    select (ev.snapshot ->> 'estimate_from')::numeric as f,
           (ev.snapshot ->> 'estimate_to')::numeric as t
    from ev
    where ev.event_type = 'task.estimate_changed' and ev.snapshot ->> 'cause' = 'edit'
  ),
  task_state as (
    -- Whole memory (not just the window): latest known state of the user's own tasks.
    select e.entity_id,
           (array_agg(e.snapshot ->> 'title' order by e.occurred_at desc)
              filter (where e.snapshot ? 'title'))[1] as title,
           (array_agg(e.workspace_label order by e.occurred_at desc))[1] as space,
           min(e.occurred_at) filter (where e.event_type = 'task.created') as created_at,
           (array_agg(case when e.event_type = 'task.completion_observed' then 'done'
                           else coalesce(e.snapshot ->> 'status_to', e.snapshot ->> 'status') end
                      order by e.occurred_at desc))[1] as last_status
    from public.memory_events e
    where e.owner_user_id = v_uid
      and e.entity_type = 'task'
      and e.about_self
      and e.event_type in ('task.created', 'task.status_changed', 'task.completed', 'task.completion_observed')
    group by e.entity_id
  ),
  unfinished as (
    select ts.*, extract(day from v_to - ts.created_at)::int as days_open
    from task_state ts
    where ts.created_at is not null
      and ts.created_at < v_to - interval '14 days'
      and coalesce(ts.last_status, 'todo') not in ('done', 'cancelled')
  )
  select jsonb_build_object(
    'enabled', true,
    'status', v_settings.status,
    'consented_at', v_settings.consented_at,
    'last_import_at', v_settings.last_import_at,
    'window', jsonb_build_object('months', v_months, 'from', v_from, 'to', v_to, 'split_at', v_mid, 'time_zone', v_tz),
    'coverage', (
      select jsonb_build_object(
        'captured_events', count(*) filter (where e.source = 'captured'
                                              and e.event_type not in ('memory.enabled', 'memory.paused', 'memory.resumed')),
        'imported_events', count(*) filter (where e.source = 'imported'),
        'first_captured_at', min(e.occurred_at) filter (where e.event_type = 'memory.enabled'),
        'first_event_at', min(e.occurred_at),
        'pauses', count(*) filter (where e.event_type = 'memory.paused'),
        'active_days', count(distinct (e.occurred_at at time zone v_tz)::date)
                         filter (where e.source = 'captured' and (e.event_type like 'task.%' or e.event_type like 'focus.%'))
      )
      from public.memory_events e
      where e.owner_user_id = v_uid and e.occurred_at <= v_to
    ),
    'monthly', (select coalesce(jsonb_agg(to_jsonb(x) order by x.month), '[]'::jsonb) from monthly x),
    'spaces', (select coalesce(jsonb_agg(to_jsonb(s) - 'workspace_id' order by s.activity desc), '[]'::jsonb) from spaces s),
    'cycle_by_priority', (select coalesce(jsonb_agg(to_jsonb(c) order by c.priority), '[]'::jsonb) from cycle c),
    'delays', jsonb_build_object(
      'completed_with_deadline', (select count(*) from comp c where c.deadline is not null),
      'completed_late', (select count(*) from comp c where c.deadline is not null and c.occurred_at > c.deadline),
      'estimate_increases', (select count(*) from est where est.t > est.f),
      'estimate_decreases', (select count(*) from est where est.t < est.f),
      'avg_increase_pct', (select round(avg((est.t - est.f) / est.f * 100)) from est where est.t > est.f and est.f > 0),
      'reopened', (select count(*) from ev where ev.event_type = 'task.status_changed' and ev.snapshot ->> 'status_from' = 'done')
    ),
    'focus', (
      select jsonb_build_object(
        'sessions', count(*),
        'minutes', coalesce(round(sum((ev.snapshot ->> 'elapsed_seconds')::numeric) / 60), 0)::int,
        'interrupted', count(*) filter (where ev.snapshot ->> 'ended_reason' in ('stopped', 'skipped', 'reset', 'switched')),
        'longest_minutes', coalesce(round(max((ev.snapshot ->> 'elapsed_seconds')::numeric) / 60), 0)::int
      )
      from ev where ev.event_type = 'focus.session_recorded'
    ),
    'unfinished', jsonb_build_object(
      'count', (select count(*) from unfinished),
      'items', (select coalesce(jsonb_agg(jsonb_build_object(
                   'title', u.title, 'space', u.space, 'created_at', u.created_at,
                   'days_open', u.days_open, 'last_status', coalesce(u.last_status, 'todo'))
                   order by u.created_at), '[]'::jsonb)
                from (select * from unfinished order by created_at limit 10) u)
    ),
    'achievements', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'title', a.snapshot ->> 'title', 'space', a.workspace_label, 'at', a.occurred_at,
               'priority', a.priority, 'source', a.source)
             order by a.priority nulls last, a.occurred_at desc), '[]'::jsonb)
      from (
        select c.* from comp c
        where c.occurred_at < v_to - interval '30 days' and c.snapshot ? 'title'
        order by c.priority nulls last, c.occurred_at desc
        limit 8
      ) a
    ),
    'sufficiency', (
      select jsonb_build_object(
        'months_with_activity', count(*) filter (where x.created + x.completed + x.observed + x.focus_sessions > 0),
        'completions', coalesce(sum(x.completed + x.observed), 0),
        'captured_completions', coalesce(sum(x.completed), 0),
        'focus_sessions', coalesce(sum(x.focus_sessions), 0),
        'enough_for_trends', count(*) filter (where x.created + x.completed + x.observed + x.focus_sessions > 0) >= 3
                             and coalesce(sum(x.completed + x.observed), 0) >= 10
      )
      from monthly x
    )
  ) into v_out;

  return v_out;
end;
$$;

revoke all on function public.memory_summary(int, text, timestamptz) from public, anon;
grant execute on function public.memory_summary(int, text, timestamptz) to authenticated;

commit;
