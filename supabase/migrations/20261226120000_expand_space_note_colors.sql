begin;

alter table public.space_notes
  drop constraint if exists space_notes_color_check;

alter table public.space_notes
  add constraint space_notes_color_check
  check (color in ('lavender', 'sky', 'mint', 'peach', 'rose', 'sunshine', 'ocean', 'neutral'));

commit;
