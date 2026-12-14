
begin;

create table if not exists public.space_notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Untitled Note',
  content text not null default '',
  color text not null default 'lavender',
  pinned boolean not null default false,
  legacy_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint space_notes_color_check
    check (color in ('lavender', 'sky', 'mint', 'peach', 'rose', 'sunshine', 'ocean', 'neutral')),
  constraint space_notes_workspace_creator_legacy_key
    unique (workspace_id, created_by, legacy_id)
);

create index if not exists space_notes_workspace_updated_idx
  on public.space_notes (workspace_id, pinned desc, updated_at desc);

alter table public.space_notes enable row level security;

drop policy if exists space_notes_member_select on public.space_notes;
create policy space_notes_member_select on public.space_notes
  for select to authenticated
  using (public.is_space_member(workspace_id));

drop policy if exists space_notes_editor_insert on public.space_notes;
create policy space_notes_editor_insert on public.space_notes
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and public.can_write_space(workspace_id)
  );

drop policy if exists space_notes_editor_update on public.space_notes;
create policy space_notes_editor_update on public.space_notes
  for update to authenticated
  using (public.can_write_space(workspace_id))
  with check (public.can_write_space(workspace_id));

drop policy if exists space_notes_editor_delete on public.space_notes;
create policy space_notes_editor_delete on public.space_notes
  for delete to authenticated
  using (public.can_write_space(workspace_id));

grant select, insert, update, delete on public.space_notes to authenticated;

commit;
