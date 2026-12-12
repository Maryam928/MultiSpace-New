-- Additive foundation for Important Events, schedule proposals, and My Journey.
begin;

create table if not exists public.important_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid references public.workspaces(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text,
  starts_at timestamptz not null,
  duration_minutes integer check (duration_minutes is null or duration_minutes between 1 and 10080),
  impact text not null default 'medium' check (impact in ('low','medium','high','critical')),
  status text not null default 'scheduled' check (status in ('scheduled','completed','cancelled')),
  event_type text not null default 'other' check (event_type in ('project_deadline','interview','presentation','competition','appointment','other')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (workspace_id is null or public.is_space_member(workspace_id))
);
create index if not exists important_events_user_start_idx on public.important_events(user_id,starts_at);
create index if not exists important_events_workspace_start_idx on public.important_events(workspace_id,starts_at) where workspace_id is not null;
alter table public.important_events enable row level security;
revoke all on public.important_events from public,anon,authenticated;
grant select,insert,update,delete on public.important_events to authenticated;
drop policy if exists important_events_own on public.important_events;
create policy important_events_own on public.important_events for all to authenticated
  using ((select auth.uid())=user_id)
  with check ((select auth.uid())=user_id and (workspace_id is null or public.is_space_member(workspace_id)));
drop trigger if exists important_events_updated_at on public.important_events;
create trigger important_events_updated_at before update on public.important_events for each row execute function public.set_updated_at();

-- Suggestions are saved as auditable proposals; approval/dismissal never edits tasks/events.
create table if not exists public.schedule_proposals (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  source_key text not null, title text not null, explanation text not null, impact text not null,
  proposal jsonb not null default '{}'::jsonb, status text not null default 'proposed' check (status in ('proposed','approved','dismissed')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(user_id,source_key)
);
create index if not exists schedule_proposals_user_time_idx on public.schedule_proposals(user_id,created_at desc);
alter table public.schedule_proposals enable row level security;
revoke all on public.schedule_proposals from public,anon,authenticated;
grant select on public.schedule_proposals to authenticated;
grant insert (user_id,source_key,title,explanation,impact,proposal) on public.schedule_proposals to authenticated;
grant update (status) on public.schedule_proposals to authenticated;
drop policy if exists schedule_proposals_own on public.schedule_proposals;
create policy schedule_proposals_own on public.schedule_proposals for all to authenticated
  using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);

create table if not exists public.journeys (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid references public.workspaces(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 160), description text,
  target_date date, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (workspace_id is null or public.is_space_member(workspace_id))
);
create index if not exists journeys_user_updated_idx on public.journeys(user_id,updated_at desc);
create index if not exists journeys_workspace_idx on public.journeys(workspace_id) where workspace_id is not null;
alter table public.journeys enable row level security;
revoke all on public.journeys from public,anon,authenticated;
grant select,insert,update,delete on public.journeys to authenticated;
drop policy if exists journeys_own on public.journeys;
create policy journeys_own on public.journeys for all to authenticated
  using ((select auth.uid())=user_id)
  with check ((select auth.uid())=user_id and (workspace_id is null or public.is_space_member(workspace_id)));
drop trigger if exists journeys_updated_at on public.journeys;
create trigger journeys_updated_at before update on public.journeys for each row execute function public.set_updated_at();

create table if not exists public.journey_milestones (
  id uuid primary key default gen_random_uuid(), journey_id uuid not null references public.journeys(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160), description text,
  target_date date, status text not null default 'not_started' check (status in ('not_started','in_progress','completed')),
  progress integer not null default 0 check (progress between 0 and 100), weight numeric(8,2) not null default 1 check (weight > 0),
  position integer not null default 0, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists journey_milestones_order_idx on public.journey_milestones(journey_id,position);
alter table public.journey_milestones enable row level security;
revoke all on public.journey_milestones from public,anon,authenticated;
grant select,insert,update,delete on public.journey_milestones to authenticated;
drop policy if exists journey_milestones_owner on public.journey_milestones;
create policy journey_milestones_owner on public.journey_milestones for all to authenticated
  using (exists(select 1 from public.journeys j where j.id=journey_id and j.user_id=(select auth.uid())))
  with check (exists(select 1 from public.journeys j where j.id=journey_id and j.user_id=(select auth.uid())));
drop trigger if exists journey_milestones_updated_at on public.journey_milestones;
create trigger journey_milestones_updated_at before update on public.journey_milestones for each row execute function public.set_updated_at();

create table if not exists public.journey_checkins (
  id uuid primary key default gen_random_uuid(), journey_id uuid not null references public.journeys(id) on delete cascade,
  milestone_id uuid references public.journey_milestones(id) on delete set null,
  description text, achievements text, checkin_date date not null default current_date,
  milestone_snapshot jsonb not null default '[]'::jsonb check (jsonb_typeof(milestone_snapshot)='array'),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists journey_checkins_date_idx on public.journey_checkins(journey_id,checkin_date desc);
create index if not exists journey_checkins_milestone_idx on public.journey_checkins(milestone_id) where milestone_id is not null;
alter table public.journey_checkins enable row level security;
revoke all on public.journey_checkins from public,anon,authenticated;
grant select,insert,update,delete on public.journey_checkins to authenticated;
drop policy if exists journey_checkins_owner on public.journey_checkins;
create policy journey_checkins_owner on public.journey_checkins for all to authenticated
  using (exists(select 1 from public.journeys j where j.id=journey_id and j.user_id=(select auth.uid())))
  with check (
    exists(select 1 from public.journeys j where j.id=journey_id and j.user_id=(select auth.uid()))
    and (milestone_id is null or exists(
      select 1 from public.journey_milestones m where m.id=milestone_id and m.journey_id=journey_checkins.journey_id
    ))
  );
drop trigger if exists journey_checkins_updated_at on public.journey_checkins;
create trigger journey_checkins_updated_at before update on public.journey_checkins for each row execute function public.set_updated_at();

create table if not exists public.journey_checkin_media (
  id uuid primary key default gen_random_uuid(), checkin_id uuid not null references public.journey_checkins(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade, storage_path text not null unique,
  file_name text not null, mime_type text not null check (mime_type like 'image/%'),
  file_size bigint not null check (file_size between 1 and 10485760), created_at timestamptz not null default now(),
  check (storage_path like (user_id::text || '/journey/%'))
);
create index if not exists journey_media_checkin_idx on public.journey_checkin_media(checkin_id);
alter table public.journey_checkin_media enable row level security;
revoke all on public.journey_checkin_media from public,anon,authenticated;
grant select,insert,delete on public.journey_checkin_media to authenticated;
drop policy if exists journey_media_owner on public.journey_checkin_media;
create policy journey_media_owner on public.journey_checkin_media for all to authenticated
  using ((select auth.uid())=user_id and exists(select 1 from public.journey_checkins c join public.journeys j on j.id=c.journey_id where c.id=checkin_id and j.user_id=(select auth.uid())))
  with check ((select auth.uid())=user_id and exists(select 1 from public.journey_checkins c join public.journeys j on j.id=c.journey_id where c.id=checkin_id and j.user_id=(select auth.uid())));

commit;
