-- ============================================================================
-- MultiSpace · Phase 9 / File Management & Storage Migration
-- ============================================================================
-- 1. Extend public.files with metadata (title, category, priority, notes, status, linked_task_id)
-- 2. Configure private Supabase Storage bucket 'space-files'
-- 3. Storage RLS policies for per-user access control
-- ============================================================================

-- 1. Extend public.files columns ----------------------------------------------
alter table public.files add column if not exists title text;
alter table public.files add column if not exists category text default 'General';
alter table public.files add column if not exists priority int default 2 check (priority between 1 and 5);
alter table public.files add column if not exists personal_note text;
alter table public.files add column if not exists deadline timestamptz;
alter table public.files add column if not exists status text not null default 'todo'
  check (status in ('todo', 'in_progress', 'completed', 'done'));
alter table public.files add column if not exists linked_task_id uuid references public.tasks(id) on delete set null;
alter table public.files add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_files_linked_task on public.files (linked_task_id);
create index if not exists idx_files_category on public.files (workspace_id, category);
create index if not exists idx_files_status on public.files (workspace_id, status);

-- 2. Create the private 'space-files' bucket ---------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'space-files',
  'space-files',
  false, -- strictly private
  52428800, -- 50 MB limit
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'text/markdown',
    'text/csv',
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
    'image/gif',
    'image/svg+xml',
    'application/zip',
    'application/x-zip-compressed'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = 52428800;

-- 3. Storage Security Policies -----------------------------------------------
-- Path format convention: <user_id>/<workspace_id>/<unique_file_path>

-- Drop existing policies if any to avoid duplication
drop policy if exists "Users can read their own space files" on storage.objects;
drop policy if exists "Users can upload their own space files" on storage.objects;
drop policy if exists "Users can update their own space files" on storage.objects;
drop policy if exists "Users can delete their own space files" on storage.objects;

-- Allow users to read their own space files
create policy "Users can read their own space files"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Allow users to upload to their own user directory
create policy "Users can upload their own space files"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Allow users to update their own space files
create policy "Users can update their own space files"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Allow users to delete their own space files
create policy "Users can delete their own space files"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'space-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
