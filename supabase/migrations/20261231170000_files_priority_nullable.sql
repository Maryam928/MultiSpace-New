-- =============================================================================
-- Files no longer carry a task priority (see 20261223140000_files_task_only_priority_status).
-- That migration removed the default but left NOT NULL on older databases, so new
-- uploads (which send priority = null) failed with:
--   null value in column "priority" of relation "files" violates not-null constraint
-- This makes the column optional. Existing values and the 1..5 check are kept.
-- Safe to run more than once.
-- =============================================================================
begin;

alter table public.files alter column priority drop not null;

commit;
