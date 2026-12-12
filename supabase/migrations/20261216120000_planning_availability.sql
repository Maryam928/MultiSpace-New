-- =============================================================================
-- Smart planner · Phase 3: working hours saved per user
-- -----------------------------------------------------------------------------
-- One row per user with the working hours the planner uses:
--   time_zone    IANA zone, e.g. 'Africa/Cairo'
--   days         {"0":[{"start":"09:00","end":"17:00"}], ... "6":[]}   0 = Sunday
--   breaks       [{"start":"13:00","end":"13:30"}]
--   unavailable  [{"start":ISO,"end":ISO,"label":"..."}]
-- Only the owner can read or change their row. Tasks are not touched.
-- The browser still validates the JSON shape (normalizeAvailability) on read,
-- so a malformed value can never break planning; the checks below keep the
-- stored value small and of the right JSON type.
-- =============================================================================
begin;

create table if not exists public.planning_availability (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  time_zone   text not null default 'UTC',
  days        jsonb not null,
  breaks      jsonb not null default '[]'::jsonb,
  unavailable jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint planning_availability_time_zone_chk
    check (char_length(time_zone) between 1 and 64 and time_zone ~ '^[A-Za-z0-9_+\-/]+$'),
  constraint planning_availability_days_chk
    check (jsonb_typeof(days) = 'object' and pg_column_size(days) <= 4096),
  constraint planning_availability_breaks_chk
    check (jsonb_typeof(breaks) = 'array' and jsonb_array_length(breaks) <= 10),
  constraint planning_availability_unavailable_chk
    check (jsonb_typeof(unavailable) = 'array' and jsonb_array_length(unavailable) <= 200
           and pg_column_size(unavailable) <= 32768)
);

comment on table public.planning_availability is
  'Smart planner working hours, one row per user. Read/write by the owner only.';

drop trigger if exists planning_availability_set_updated_at on public.planning_availability;
create trigger planning_availability_set_updated_at
  before update on public.planning_availability
  for each row execute function public.set_updated_at();

alter table public.planning_availability enable row level security;

drop policy if exists "planning_availability_select_own" on public.planning_availability;
create policy "planning_availability_select_own"
  on public.planning_availability for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "planning_availability_insert_own" on public.planning_availability;
create policy "planning_availability_insert_own"
  on public.planning_availability for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "planning_availability_update_own" on public.planning_availability;
create policy "planning_availability_update_own"
  on public.planning_availability for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "planning_availability_delete_own" on public.planning_availability;
create policy "planning_availability_delete_own"
  on public.planning_availability for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.planning_availability from anon, authenticated;
grant select, insert, delete on public.planning_availability to authenticated;
-- user_id is included because the browser saves with an upsert (ON CONFLICT DO UPDATE
-- sets every sent column). The update policy's WITH CHECK keeps it equal to auth.uid().
grant update (user_id, time_zone, days, breaks, unavailable) on public.planning_availability to authenticated;

commit;
