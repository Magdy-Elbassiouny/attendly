-- In-app notifications with optional email delivery.
--  * notifications: one row per user and event. dedupe_key is unique, so retries and repeated
--    triggers never create duplicates (insert ... on conflict do nothing).
--  * notification_preferences: per-user switches by category; email is opt-in.
--  * notification_deliveries: email queue (status, attempts, last error), processed by the
--    trusted server job; rows exist only for users who opted into email.
-- Text is not stored: the app renders each kind from its params in the reader's language.
create table if not exists public.notifications (
 id bigint generated always as identity primary key,
 user_id uuid not null references public.profiles(id) on delete cascade,
 kind text not null check (kind in ('lecture_reminder','lecture_rescheduled','lecture_cancelled','attendance_opened',
   'attendance_recorded','attendance_low','attendance_low_course','device_request')),
 params jsonb not null default '{}',
 link text check (link is null or link like '/%'),
 dedupe_key text not null unique,
 created_at timestamptz not null default now(),
 read_at timestamptz
);
create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc);
create index if not exists notifications_unread_idx on public.notifications(user_id) where read_at is null;

create table if not exists public.notification_preferences (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 lecture_reminders boolean not null default true,
 lecture_changes boolean not null default true,
 attendance_updates boolean not null default true,
 email boolean not null default false,
 updated_at timestamptz not null default now()
);

create table if not exists public.notification_deliveries (
 id bigint generated always as identity primary key,
 notification_id bigint not null references public.notifications(id) on delete cascade,
 channel text not null check (channel in ('email')),
 status text not null default 'pending' check (status in ('pending','sent','failed')),
 attempts integer not null default 0,
 last_error text,
 next_attempt_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique (notification_id, channel)
);
create index if not exists notification_deliveries_pending_idx on public.notification_deliveries(next_attempt_at) where status='pending';

alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notification_deliveries enable row level security;
drop policy if exists notifications_own_read on public.notifications;
create policy notifications_own_read on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists notification_prefs_own_read on public.notification_preferences;
create policy notification_prefs_own_read on public.notification_preferences for select to authenticated using (user_id = auth.uid());
grant select on public.notifications, public.notification_preferences to authenticated;
-- Deliveries are server-only (service role bypasses RLS; no policies for users).

do $$ begin
 if exists (select 1 from pg_publication where pubname='supabase_realtime')
  and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='notifications') then
  execute 'alter publication supabase_realtime add table public.notifications';
 end if;
end $$;

-- Internal: create one notification (respecting preferences) and queue email if opted in.
create or replace function public.notify(p_user uuid, p_kind text, p_params jsonb, p_link text, p_dedupe text) returns void
language plpgsql security definer set search_path = '' as $$
declare prefs public.notification_preferences; nid bigint;
begin
 select * into prefs from public.notification_preferences where user_id=p_user;
 if found then
  if p_kind='lecture_reminder' and not prefs.lecture_reminders then return; end if;
  if p_kind in ('lecture_rescheduled','lecture_cancelled') and not prefs.lecture_changes then return; end if;
  if p_kind in ('attendance_opened','attendance_recorded','attendance_low','attendance_low_course') and not prefs.attendance_updates then return; end if;
 end if;
 insert into public.notifications(user_id,kind,params,link,dedupe_key) values(p_user,p_kind,coalesce(p_params,'{}'),p_link,p_dedupe)
 on conflict (dedupe_key) do nothing returning id into nid;
 if nid is not null and coalesce(prefs.email,false) then
  insert into public.notification_deliveries(notification_id,channel) values(nid,'email') on conflict do nothing;
 end if;
end $$;
revoke all on function public.notify(uuid,text,jsonb,text,text) from public,anon,authenticated;

create or replace function public.lecture_params(s public.lecture_sessions) returns jsonb
language sql stable security definer set search_path = '' as $$
 select jsonb_build_object('lecture_id',s.id,'course_id',s.course_id,'course_code',c.code,'course_name',c.name,
  'title',s.title,'at',s.scheduled_at,'room',s.room,'closes_at',s.closes_at)
 from public.courses c where c.id=s.course_id
$$;
revoke all on function public.lecture_params(public.lecture_sessions) from public,anon,authenticated;

-- Low attendance after a lecture closes: each student under the threshold (>= 3 eligible records)
-- gets one alert per course per week; the course's lecturers get one summary per course per week.
create or replace function public.check_low_attendance(p_course uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare threshold integer; tz text; wk text; r record; below integer := 0; c public.courses;
begin
 select low_attendance_threshold, timezone into threshold, tz from public.system_settings where id;
 select * into c from public.courses where id=p_course;
 wk := to_char(now() at time zone coalesce(tz,'Africa/Cairo'), 'IYYY-IW');
 for r in
  select a.student_id,
   round(100.0*count(*) filter (where a.status in ('present','late'))/nullif(count(*) filter (where a.status<>'excused'),0)) as rate,
   count(*) filter (where a.status<>'excused') as eligible
  from public.attendance_records a join public.lecture_sessions s on s.id=a.session_id
  where s.course_id=p_course and s.state='closed'
  group by a.student_id
 loop
  if r.eligible >= 3 and r.rate < threshold then
   below := below + 1;
   perform public.notify(r.student_id,'attendance_low',
    jsonb_build_object('course_id',p_course,'course_code',c.code,'course_name',c.name,'rate',r.rate,'threshold',threshold),
    '/student/courses/'||p_course, 'low:'||p_course||':'||r.student_id||':'||wk);
  end if;
 end loop;
 if below > 0 then
  perform public.notify(d.doctor_id,'attendance_low_course',
   jsonb_build_object('course_id',p_course,'course_code',c.code,'course_name',c.name,'count',below,'threshold',threshold),
   '/doctor/courses/'||p_course, 'lowcourse:'||p_course||':'||d.doctor_id||':'||wk)
  from public.doctor_course_assignments d where d.course_id=p_course;
 end if;
end $$;
revoke all on function public.check_low_attendance(uuid) from public,anon,authenticated;

-- Lecture lifecycle -> notifications.
create or replace function public.notify_lecture_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p jsonb;
begin
 p := public.lecture_params(new);
 -- Attendance opened: everyone on the roster (frozen when the lecture started).
 if new.state='active' and old.state='scheduled' then
  perform public.notify(r.student_id,'attendance_opened',p,'/student/scan','opened:'||new.id||':'||r.student_id)
  from public.session_roster r where r.session_id=new.id;
 end if;
 -- Cancelled: enrolled students, for lectures in the next 14 days (later ones show on the timetable).
 if new.state='cancelled' and old.state in ('scheduled','active') and new.scheduled_at < now() + interval '14 days' then
  perform public.notify(e.student_id,'lecture_cancelled',p,'/student/schedule','cancel:'||new.id||':'||e.student_id)
  from public.course_enrollments e where e.course_id=new.course_id and e.approved;
 end if;
 -- Rescheduled (or moved room) while still scheduled, within the next 30 days.
 if new.state='scheduled' and old.state='scheduled'
  and (new.scheduled_at is distinct from old.scheduled_at or new.room is distinct from old.room)
  and new.scheduled_at < now() + interval '30 days' then
  p := p || jsonb_build_object('previous_at',old.scheduled_at,'previous_room',old.room);
  perform public.notify(e.student_id,'lecture_rescheduled',p,'/student/schedule',
   'resched:'||new.id||':'||extract(epoch from new.scheduled_at)::bigint||':'||coalesce(new.room,'')||':'||e.student_id)
  from public.course_enrollments e where e.course_id=new.course_id and e.approved;
 end if;
 return new;
end $$;
drop trigger if exists lecture_notifications on public.lecture_sessions;
create trigger lecture_notifications after update on public.lecture_sessions
 for each row execute function public.notify_lecture_change();

-- Attendance confirmed (QR or manual) -> the student, only once the record exists.
create or replace function public.notify_attendance_recorded() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions;
begin
 if new.status in ('present','late') and (tg_op='INSERT' or old.status not in ('present','late')) then
  select * into s from public.lecture_sessions where id=new.session_id;
  perform public.notify(new.student_id,'attendance_recorded',
   public.lecture_params(s) || jsonb_build_object('status',new.status),
   '/student/attendance','recorded:'||new.session_id||':'||new.student_id);
 end if;
 return new;
end $$;
drop trigger if exists attendance_notifications on public.attendance_records;
create trigger attendance_notifications after insert or update of status on public.attendance_records
 for each row execute function public.notify_attendance_recorded();

-- Device change requests -> super admins.
create or replace function public.notify_device_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 perform public.notify(p.id,'device_request',jsonb_build_object('student_id',new.student_id,'label',new.label),
  '/super-admin/students','device:'||new.id||':'||p.id)
 from public.profiles p where p.role='super_admin' and p.is_active;
 return new;
end $$;
drop trigger if exists device_request_notifications on public.device_change_requests;
create trigger device_request_notifications after insert on public.device_change_requests
 for each row execute function public.notify_device_request();

-- Reminders for lectures starting within the next hour: enrolled students and the lecturers.
-- Safe to run as often as wanted: dedupe keys make it idempotent.
create or replace function public.send_lecture_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions; n integer := 0;
begin
 for s in select * from public.lecture_sessions
  where state='scheduled' and scheduled_at > now() and scheduled_at <= now() + interval '60 minutes'
 loop
  perform public.notify(e.student_id,'lecture_reminder',public.lecture_params(s),'/student/schedule','remind:'||s.id||':'||e.student_id)
  from public.course_enrollments e where e.course_id=s.course_id and e.approved;
  perform public.notify(d.doctor_id,'lecture_reminder',public.lecture_params(s),'/doctor/lectures/'||s.id,'remind:'||s.id||':'||d.doctor_id)
  from public.doctor_course_assignments d where d.course_id=s.course_id;
  n := n + 1;
 end loop;
 return n;
end $$;
revoke all on function public.send_lecture_reminders() from public,anon,authenticated;
grant execute on function public.send_lecture_reminders() to service_role;

-- Users: mark read and set preferences (only their own).
create or replace function public.mark_notifications_read(p_ids bigint[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED'; end if;
 update public.notifications set read_at=now()
 where user_id=auth.uid() and read_at is null and (p_ids is null or id = any(p_ids));
 get diagnostics n = row_count;
 return n;
end $$;
create or replace function public.set_notification_preferences(p_reminders boolean, p_changes boolean, p_attendance boolean, p_email boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED'; end if;
 insert into public.notification_preferences(user_id,lecture_reminders,lecture_changes,attendance_updates,email,updated_at)
 values(auth.uid(),p_reminders,p_changes,p_attendance,p_email,now())
 on conflict (user_id) do update set lecture_reminders=excluded.lecture_reminders, lecture_changes=excluded.lecture_changes,
  attendance_updates=excluded.attendance_updates, email=excluded.email, updated_at=now();
end $$;
revoke all on function public.mark_notifications_read(bigint[]) from public,anon;
revoke all on function public.set_notification_preferences(boolean,boolean,boolean,boolean) from public,anon;
grant execute on function public.mark_notifications_read(bigint[]) to authenticated;
grant execute on function public.set_notification_preferences(boolean,boolean,boolean,boolean) to authenticated;

-- Run reminders every 5 minutes inside the database when pg_cron is available (Supabase).
-- Elsewhere (local demo, tests) this is skipped; the daily app job also calls the function.
do $$ begin
 if exists (select 1 from pg_available_extensions where name='pg_cron') then
  create extension if not exists pg_cron;
  perform cron.schedule('attendx-lecture-reminders','*/5 * * * *','select public.send_lecture_reminders()');
 end if;
exception when others then
 raise notice 'pg_cron not scheduled: %', sqlerrm;
end $$;

-- Low-attendance alerts run after a lecture's absences are written (manual close and expiry).
create or replace function public.transition_session(p_session uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions; course_active boolean;
begin
 select * into s from public.lecture_sessions where id=p_session for update;
 if not found or not public.manages_course(s.course_id) then raise exception 'FORBIDDEN'; end if;

 if p_action='start' and s.state='scheduled' then
  select attendance_enabled into course_active from public.courses where id=s.course_id;
  if not coalesce(course_active, true) then
   raise exception 'COURSE_ATTENDANCE_DISABLED';
  end if;
  insert into public.session_roster(session_id,student_id) select s.id,student_id from public.course_enrollments where course_id=s.course_id and approved;
  update public.lecture_sessions set state='active',started_at=clock_timestamp(),closes_at=clock_timestamp()+make_interval(mins=>duration_minutes),qr_version=qr_version+1 where id=s.id;
 elsif p_action in ('pause','resume') and s.state='active' and s.closes_at>clock_timestamp() then
  update public.lecture_sessions set paused=(p_action='pause'),qr_version=qr_version+1 where id=s.id;
 elsif p_action='close' and s.state='active' then
  update public.lecture_sessions set state='closed',closed_at=clock_timestamp(),qr_version=qr_version+1 where id=s.id;
  if s.lecture_group is null then
   insert into public.attendance_records(student_id,session_id,status,method)
   select student_id,s.id,'absent','system' from public.session_roster where session_id=s.id on conflict(student_id,session_id) do nothing;
  else
   perform public.finalize_lecture_group(s.lecture_group);
  end if;
  -- After absences exist: alert students under the attendance threshold (once per week).
  perform public.check_low_attendance(s.course_id);
 elsif p_action='cancel' and s.state in ('scheduled','active') then
  update public.lecture_sessions set state='cancelled',qr_version=qr_version+1 where id=s.id;
  perform public.finalize_lecture_group(s.lecture_group);
 else raise exception 'INVALID_TRANSITION';
 end if;
end $$;

create or replace function public.close_expired_sessions() returns integer language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions; n integer:=0;
begin
 for s in select * from public.lecture_sessions where state='active' and closes_at<=clock_timestamp() for update skip locked loop
  update public.lecture_sessions set state='closed',closed_at=clock_timestamp(),qr_version=qr_version+1 where id=s.id;
  if s.lecture_group is null then
   insert into public.attendance_records(student_id,session_id,status,method)
   select student_id,s.id,'absent','system' from public.session_roster where session_id=s.id on conflict(student_id,session_id) do nothing;
  else
   perform public.finalize_lecture_group(s.lecture_group);
  end if;
  -- After absences exist: alert students under the attendance threshold (once per week).
  perform public.check_low_attendance(s.course_id);
  n:=n+1;
 end loop;
 delete from public.rate_limits where window_start < now()-interval '1 day';
 return n;
end $$;
revoke all on function public.close_expired_sessions() from public,anon,authenticated;
grant execute on function public.close_expired_sessions() to service_role;

