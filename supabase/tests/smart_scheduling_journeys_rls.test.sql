-- Run ONLY against the isolated local Supabase database:
--   supabase start
--   supabase test db supabase/tests/smart_scheduling_journeys_rls.test.sql
-- supabase test db wraps each file in a transaction; this file also rolls its fixtures back.
-- The CLI targets local by default; never pass --remote or a remote --db-url for this test.

begin;
select plan(23);

insert into auth.users (id, instance_id, aud, role, email)
values
  ('11111111-1111-4111-8111-111111111111','00000000-0000-0000-0000-000000000000','authenticated','authenticated','phase1-a@example.invalid'),
  ('22222222-2222-4222-8222-222222222222','00000000-0000-0000-0000-000000000000','authenticated','authenticated','phase1-b@example.invalid'),
  ('33333333-3333-4333-8333-333333333333','00000000-0000-0000-0000-000000000000','authenticated','authenticated','phase1-m@example.invalid');
insert into public.workspaces(id,user_id,name,type)
values ('44444444-4444-4444-8444-444444444444','11111111-1111-4111-8111-111111111111','RLS Test Space','study');
insert into public.workspace_members(workspace_id,user_id,role)
values ('44444444-4444-4444-8444-444444444444','33333333-3333-4333-8333-333333333333','editor');
select set_config('request.jwt.claims','{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}',true);
insert into public.important_events(user_id,workspace_id,title,starts_at)
values ('11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444444','Test interview',now()+interval '2 days');
insert into public.journeys(id,user_id,title)
values ('55555555-5555-4555-8555-555555555555','11111111-1111-4111-8111-111111111111','Test learning track');
insert into public.journey_milestones(id,journey_id,title)
values ('66666666-6666-4666-8666-666666666666','55555555-5555-4555-8555-555555555555','Test milestone');
insert into public.journey_checkins(id,journey_id,milestone_id,achievements,milestone_snapshot)
values ('77777777-7777-4777-8777-777777777777','55555555-5555-4555-8555-555555555555','66666666-6666-4666-8666-666666666666','Saved check-in','[{"title":"Test milestone","status":"not_started","progress":0}]');
insert into public.journey_checkin_media(checkin_id,user_id,storage_path,file_name,mime_type,file_size)
values ('77777777-7777-4777-8777-777777777777','11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111/journey/test.png','test.png','image/png',100);
insert into storage.objects(bucket_id,name)
values ('space-files','11111111-1111-4111-8111-111111111111/journey/test.png');
insert into public.schedule_proposals(user_id,source_key,title,explanation,impact,proposal)
values ('11111111-1111-4111-8111-111111111111','test','Test proposal','Reason','Impact','{}');

set local role authenticated;
select is((select count(*)::int from public.important_events),1,'owner reads own Important Event');
select is((select count(*)::int from public.journeys),1,'owner reads own Journey');
select is((select count(*)::int from public.journey_milestones),1,'owner reads own milestone');
select is((select count(*)::int from public.journey_checkins),1,'owner reads own check-in');
select is((select count(*)::int from public.journey_checkin_media),1,'owner reads own media metadata');
select is((select count(*)::int from storage.objects where bucket_id='space-files' and name='11111111-1111-4111-8111-111111111111/journey/test.png'),1,'owner storage read policy permits signed URL creation');
select is((select count(*)::int from public.schedule_proposals),1,'owner reads own schedule proposal');
reset role;

insert into public.important_events(user_id,title,starts_at)
values ('11111111-1111-4111-8111-111111111111','Personal event',now()+interval '2 days');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
select is((select count(*)::int from public.important_events),0,'unrelated user cannot read event');
select is((select count(*)::int from public.journeys),0,'unrelated user cannot read Journey');
select is((select count(*)::int from public.journey_checkin_media),0,'unrelated user cannot read media metadata');
select is((select count(*)::int from storage.objects where bucket_id='space-files' and name='11111111-1111-4111-8111-111111111111/journey/test.png'),0,'unrelated user cannot access Journey image object');
select is((select count(*)::int from public.schedule_proposals),0,'unrelated user cannot read proposals');
select throws_ok($$insert into public.important_events(user_id,title,starts_at) values ('11111111-1111-4111-8111-111111111111','forbidden',now())$$,'42501',null,'unrelated user cannot insert another owner event');
select throws_ok($$insert into public.important_events(user_id,workspace_id,title,starts_at) values ('22222222-2222-4222-8222-222222222222','44444444-4444-4444-8444-444444444444','unauthorized Space event',now())$$,'42501',null,'unrelated user cannot attach event to unauthorized Space');
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',true);
-- Space events are shared with its members (20261210130000); personal ones are not.
select is((select count(*)::int from public.important_events),1,'workspace member reads the Space event');
select is((select count(*)::int from public.important_events where title='Personal event'),0,'workspace member cannot read another users personal event');
select is((select count(*)::int from public.journeys),0,'workspace member cannot read another users Journey');
insert into public.important_events(user_id,workspace_id,title,starts_at)
values ('33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','Member own event',now()+interval '3 days');
select is((select count(*)::int from public.important_events),2,'workspace member can create and read own related event');
insert into public.journeys(user_id,workspace_id,title)
values ('33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','Member own Journey');
select is((select count(*)::int from public.journeys),1,'workspace member can create and read own related Journey');
reset role;

delete from public.workspace_members where workspace_id='44444444-4444-4444-8444-444444444444' and user_id='33333333-3333-4333-8333-333333333333';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}',true);
select is((select count(*)::int from public.important_events),1,'removed member retains access to own event');
select is((select count(*)::int from public.journeys),1,'removed member retains access to own Journey');
update public.important_events set workspace_id=null where title='Member own event';
select is((select count(*)::int from public.important_events where title='Member own event' and workspace_id is null),1,'removed member can unlink own event from the Space');
update public.journeys set workspace_id=null where title='Member own Journey';
select is((select count(*)::int from public.journeys where title='Member own Journey' and workspace_id is null),1,'removed member can unlink own Journey from the Space');
reset role;

select * from finish();
rollback;
