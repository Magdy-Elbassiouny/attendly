-- Teaching assistants and sections.
--  * lecture_sessions.kind: 'lecture' (the lecturer's) or 'section' (tutorial/lab, usually run by
--    teaching assistants). Existing rows are lectures.
--  * course_assistants: assistants assigned to a course, separate from lecturers
--    (doctor_course_assignments). An assistant account is never a lecturer account.
--  * Assistants manage sections of their courses only: create, start/close, QR, manual check-in,
--    edits. They can't change course settings, delete lectures, or see lecture attendance.
--  * Lecture and section attendance are separate rates; each has to meet the threshold.
alter table public.lecture_sessions add column if not exists kind text not null default 'lecture' check (kind in ('lecture','section'));
alter table public.lecture_series add column if not exists kind text not null default 'lecture' check (kind in ('lecture','section'));
create index if not exists lecture_sessions_course_kind_idx on public.lecture_sessions(course_id, kind);

create table if not exists public.course_assistants (
 assistant_id uuid not null references public.profiles(id) on delete cascade,
 course_id uuid not null references public.courses(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key (assistant_id, course_id)
);
create index if not exists course_assistants_course_idx on public.course_assistants(course_id);
alter table public.course_assistants enable row level security;

create or replace function public.assists_course(p_course uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select coalesce(public.current_role() = 'assistant' and exists(
  select 1 from public.course_assistants where assistant_id = auth.uid() and course_id = p_course), false)
$$;
-- Who may run a session of this kind: lecturers/admins for both kinds, assistants for sections.
create or replace function public.manages_kind(p_course uuid, p_kind text) returns boolean language sql stable security definer set search_path = '' as $$
 select public.manages_course(p_course) or (p_kind = 'section' and public.assists_course(p_course))
$$;
create or replace function public.can_read_course(p_course uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select public.manages_course(p_course) or public.assists_course(p_course)
  or exists(select 1 from public.course_enrollments where student_id = auth.uid() and course_id = p_course and approved)
$$;
create or replace function public.can_read_student(p_student uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select p_student = auth.uid() or public.current_role() in ('admin', 'super_admin') or exists (
  select 1 from public.course_enrollments e join public.doctor_course_assignments a using(course_id)
  where e.student_id=p_student and a.doctor_id=auth.uid() and public.current_role()='doctor') or exists (
  select 1 from public.course_enrollments e join public.course_assistants x using(course_id)
  where e.student_id=p_student and x.assistant_id=auth.uid() and public.current_role()='assistant')
$$;
revoke all on function public.assists_course(uuid), public.manages_kind(uuid,text) from public,anon;
grant execute on function public.assists_course(uuid), public.manages_kind(uuid,text) to authenticated;

create or replace function public.validate_assistant() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if not exists(select 1 from public.profiles where id=new.assistant_id and role='assistant') then raise exception 'INVALID_INPUT'; end if;
 return new;
end $$;
drop trigger if exists valid_assistant on public.course_assistants;
create trigger valid_assistant before insert or update on public.course_assistants for each row execute function public.validate_assistant();
drop trigger if exists audit_mutation on public.course_assistants;
create trigger audit_mutation after insert or update or delete on public.course_assistants for each row execute function public.audit_change();

drop policy if exists assistants_read on public.course_assistants;
create policy assistants_read on public.course_assistants for select to authenticated using (public.can_read_course(course_id));
drop policy if exists admin_write on public.course_assistants;
create policy admin_write on public.course_assistants for all to authenticated
 using (public.current_role() in ('admin','super_admin')) with check (public.current_role() in ('admin','super_admin'));
grant select on public.course_assistants to authenticated;
grant insert, update, delete on public.course_assistants to authenticated;

-- Assistants see their courses' sections (not the lecturer's lectures) and their attendance.
drop policy if exists session_read on public.lecture_sessions;
create policy session_read on public.lecture_sessions for select to authenticated
 using (public.can_read_course(course_id) and (kind = 'section' or public.current_role() is distinct from 'assistant'));
drop policy if exists lecture_series_read on public.lecture_series;
create policy lecture_series_read on public.lecture_series for select to authenticated
 using (public.can_read_course(course_id) and (kind = 'section' or public.current_role() is distinct from 'assistant'));
drop policy if exists roster_read on public.session_roster;
create policy roster_read on public.session_roster for select to authenticated using (student_id=auth.uid() or exists(
 select 1 from public.lecture_sessions s where s.id=session_id and public.manages_kind(s.course_id,s.kind)));
drop policy if exists attendance_read on public.attendance_records;
create policy attendance_read on public.attendance_records for select to authenticated using (student_id=auth.uid() or exists(
 select 1 from public.lecture_sessions s where s.id=session_id and public.manages_kind(s.course_id,s.kind)));
drop policy if exists enrollment_read on public.course_enrollments;
create policy enrollment_read on public.course_enrollments for select to authenticated
 using (student_id=auth.uid() or public.manages_course(course_id) or public.assists_course(course_id));

-- Display names of a course's assistants for its members.
create or replace function public.course_assistant_names(p_course uuid) returns table(full_name text)
language sql stable security definer set search_path = '' as $$
 select p.full_name from public.profiles p join public.course_assistants a on a.assistant_id=p.id
 where a.course_id=p_course and public.can_read_course(p_course) order by p.full_name
$$;
revoke all on function public.course_assistant_names(uuid) from public,anon;
grant execute on function public.course_assistant_names(uuid) to authenticated;


create or replace function public.set_user_role(p_user uuid, p_role public.app_role) returns void language plpgsql security definer set search_path = '' as $$
declare
 cur_role public.app_role;
 target_cur_role public.app_role;
begin
 cur_role := public.current_role();
 if cur_role not in ('admin', 'super_admin') or auth.uid() = p_user then
  raise exception 'FORBIDDEN';
 end if;
 
 select role into target_cur_role from public.profiles where id = p_user;
 if not found then raise exception 'NOT_FOUND'; end if;
 
 -- Admin cannot promote to or demote a super_admin
 if (p_role = 'super_admin' or target_cur_role = 'super_admin') and cur_role <> 'super_admin' then
  raise exception 'FORBIDDEN';
 end if;
 
 -- Never assign super_admin to an unverified email address
 if p_role = 'super_admin' and not exists(select 1 from auth.users where id = p_user and email_confirmed_at is not null) then
  raise exception 'EMAIL_NOT_VERIFIED';
 end if;

 if exists(select 1 from public.doctor_course_assignments where doctor_id=p_user) or exists(select 1 from public.course_enrollments where student_id=p_user)
  or exists(select 1 from public.course_assistants where assistant_id=p_user) then
  raise exception 'INVALID_INPUT';
 end if;

 update public.profiles set role=p_role where id=p_user;
 delete from public.student_profiles where id=p_user;
 delete from public.doctor_profiles where id=p_user;
 if p_role='student' then insert into public.student_profiles(id) values(p_user); end if;
 if p_role='doctor' then insert into public.doctor_profiles(id) values(p_user); end if;
 
 insert into public.audit_logs(actor_id, action, resource, resource_id, details)
 values(auth.uid(), 'ROLE_CHANGED', 'profiles', p_user::text, jsonb_build_object('old_role', target_cur_role, 'new_role', p_role));
end $$;

drop function if exists public.create_lecture(uuid,text,timestamptz,integer,integer);
create or replace function public.create_lecture(p_course uuid,p_title text,p_scheduled timestamptz,p_duration integer,p_late integer,p_kind text default 'lecture') returns uuid
language plpgsql security definer set search_path = '' as $$
declare result uuid;
begin
 if p_kind not in ('lecture','section') then raise exception 'INVALID_INPUT'; end if;
 if not public.manages_kind(p_course,p_kind) then raise exception 'FORBIDDEN'; end if;
 insert into public.lecture_sessions(course_id,title,scheduled_at,duration_minutes,late_after_minutes,created_by,kind)
 values(p_course,p_title,p_scheduled,p_duration,p_late,auth.uid(),p_kind) returning id into result;
 return result;
end $$;
revoke all on function public.create_lecture(uuid,text,timestamptz,integer,integer,text) from public,anon;
grant execute on function public.create_lecture(uuid,text,timestamptz,integer,integer,text) to authenticated;

drop function if exists public.create_lecture_week(uuid,integer,text[],timestamptz[],integer,integer,text,text);
create or replace function public.create_lecture_week(p_course uuid,p_week integer,p_titles text[],p_slots timestamptz[],p_duration integer,p_late integer,p_room text default null,p_description text default null,p_kind text default 'lecture') returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare g uuid := gen_random_uuid(); ids uuid[] := '{}'; new_id uuid; i integer;
begin
 if p_kind not in ('lecture','section') then raise exception 'INVALID_INPUT'; end if;
 if not public.manages_kind(p_course,p_kind) then raise exception 'FORBIDDEN'; end if;
 if p_week is null or p_week not between 1 and 60 then raise exception 'INVALID_INPUT'; end if;
 if coalesce(array_length(p_slots,1),0) not between 1 and 12 or array_length(p_titles,1) is distinct from array_length(p_slots,1) then
  raise exception 'INVALID_INPUT';
 end if;
 for i in 1..array_length(p_slots,1) loop
  insert into public.lecture_sessions(course_id,title,scheduled_at,duration_minutes,late_after_minutes,created_by,week_number,lecture_group,slot_number,room,description,kind)
  values(p_course,p_titles[i],p_slots[i],p_duration,p_late,auth.uid(),p_week,g,i,nullif(btrim(p_room),''),nullif(btrim(p_description),''),p_kind) returning id into new_id;
  ids := ids || new_id;
 end loop;
 return ids;
exception when check_violation then raise exception 'INVALID_INPUT';
end $$;
revoke all on function public.create_lecture_week(uuid,integer,text[],timestamptz[],integer,integer,text,text,text) from public,anon;
grant execute on function public.create_lecture_week(uuid,integer,text[],timestamptz[],integer,integer,text,text,text) to authenticated;

drop function if exists public.create_lecture_series(uuid,text,smallint[],time,integer,integer,text,text,date,date);
create or replace function public.create_lecture_series(
 p_course uuid, p_title text, p_weekdays smallint[], p_start time, p_duration integer, p_late integer,
 p_room text, p_description text, p_starts date, p_ends date, p_kind text default 'lecture'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare sid uuid; tz text; d date; n integer := 0;
begin
 if p_kind not in ('lecture','section') then raise exception 'INVALID_INPUT'; end if;
 if not public.manages_kind(p_course,p_kind) then raise exception 'FORBIDDEN'; end if;
 select timezone into tz from public.system_settings where id;
 insert into public.lecture_series(course_id,title,weekdays,start_time,duration_minutes,late_after_minutes,room,description,starts_on,ends_on,timezone,created_by,kind)
 values(p_course,btrim(p_title),p_weekdays,p_start,p_duration,p_late,nullif(btrim(p_room),''),nullif(btrim(p_description),''),p_starts,p_ends,coalesce(tz,'Africa/Cairo'),auth.uid(),p_kind)
 returning id into sid;
 d := p_starts;
 while d <= p_ends loop
  if extract(dow from d)::smallint = any(p_weekdays) then
   insert into public.lecture_sessions(course_id,title,scheduled_at,duration_minutes,late_after_minutes,created_by,room,description,series_id,occurrence_date,kind)
   values(p_course,btrim(p_title),public.local_to_utc(d,p_start,coalesce(tz,'Africa/Cairo')),p_duration,p_late,auth.uid(),
          nullif(btrim(p_room),''),nullif(btrim(p_description),''),sid,d,p_kind)
   on conflict (series_id, occurrence_date) where series_id is not null do nothing;
   n := n + 1;
  end if;
  d := d + 1;
 end loop;
 if n = 0 then raise exception 'INVALID_INPUT'; end if;
 insert into public.audit_logs(actor_id,action,resource,resource_id,details)
 values(auth.uid(),'SERIES_CREATED','lecture_series',sid::text,jsonb_build_object('course_id',p_course,'lectures',n));
 return sid;
exception when check_violation or invalid_text_representation then raise exception 'INVALID_INPUT';
end $$;
revoke all on function public.create_lecture_series(uuid,text,smallint[],time,integer,integer,text,text,date,date,text) from public,anon;
grant execute on function public.create_lecture_series(uuid,text,smallint[],time,integer,integer,text,text,date,date,text) to authenticated;

create or replace function public.transition_session(p_session uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions; course_active boolean;
begin
 select * into s from public.lecture_sessions where id=p_session for update;
 if not found or not public.manages_kind(s.course_id,s.kind) then raise exception 'FORBIDDEN'; end if;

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

create or replace function public.manual_check_in(p_session uuid, p_student uuid, p_status public.attendance_status, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions; existing public.attendance_records; reason text := btrim(coalesce(p_reason,''));
begin
 select * into s from public.lecture_sessions where id=p_session for update;
 if not found or not public.manages_kind(s.course_id,s.kind) then raise exception 'FORBIDDEN'; end if;
 if s.state not in ('active','closed') then raise exception 'INVALID_TRANSITION'; end if;
 if p_status not in ('present','late') or length(reason) not between 5 and 500 then raise exception 'INVALID_INPUT'; end if;
 if not exists(select 1 from public.course_enrollments where course_id=s.course_id and student_id=p_student and approved) then
  raise exception 'NOT_ENROLLED';
 end if;

 -- Already attended (this lecture, or any slot of the same week)?
 if exists(
  select 1 from public.attendance_records a join public.lecture_sessions o on o.id=a.session_id
  where a.student_id=p_student and a.status in ('present','late','excused')
   and (o.id=s.id or (s.lecture_group is not null and o.lecture_group=s.lecture_group))
 ) then raise exception 'ALREADY_RECORDED'; end if;

 -- A student who enrolled after the lecture started joins its roster now.
 insert into public.session_roster(session_id,student_id) values(s.id,p_student) on conflict do nothing;

 -- Replace an absence written for this lecture (or for the student's week).
 for existing in
  select a.* from public.attendance_records a join public.lecture_sessions o on o.id=a.session_id
  where a.student_id=p_student and a.status='absent'
   and (o.id=s.id or (s.lecture_group is not null and o.lecture_group=s.lecture_group))
 loop
  if existing.session_id=s.id then
   insert into public.attendance_adjustments(attendance_id,actor_id,old_status,new_status,reason)
   values(existing.id,auth.uid(),'absent',p_status,reason);
   update public.attendance_records set status=p_status,method='manual' where id=existing.id;
  else
   delete from public.attendance_adjustments where attendance_id=existing.id;
   delete from public.attendance_records where id=existing.id;
  end if;
 end loop;

 if not exists(select 1 from public.attendance_records where session_id=s.id and student_id=p_student) then
  insert into public.attendance_records(student_id,session_id,status,method) values(p_student,s.id,p_status,'manual')
  returning * into existing;
  insert into public.attendance_adjustments(attendance_id,actor_id,old_status,new_status,reason)
  values(existing.id,auth.uid(),null,p_status,reason);
 end if;

 insert into public.audit_logs(actor_id,action,resource,resource_id,details)
 values(auth.uid(),'MANUAL_CHECK_IN','attendance_records',p_session::text||':'||p_student::text,
  jsonb_build_object('status',p_status,'reason',reason));
end $$;

create or replace function public.update_lecture(
 p_session uuid, p_title text, p_scheduled timestamptz, p_duration integer, p_late integer, p_room text, p_description text
) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions;
begin
 select * into s from public.lecture_sessions where id=p_session for update;
 if not found or not public.manages_kind(s.course_id,s.kind) then raise exception 'FORBIDDEN'; end if;
 if s.state <> 'scheduled' then raise exception 'INVALID_TRANSITION'; end if;
 update public.lecture_sessions set title=btrim(p_title), scheduled_at=p_scheduled, duration_minutes=p_duration,
  late_after_minutes=p_late, room=nullif(btrim(p_room),''), description=nullif(btrim(p_description),'')
 where id=s.id;
 insert into public.audit_logs(actor_id,action,resource,resource_id,details)
 values(auth.uid(),'LECTURE_UPDATED','lecture_sessions',s.id::text,jsonb_build_object('scheduled_at',p_scheduled,'previous',s.scheduled_at));
exception when check_violation then raise exception 'INVALID_INPUT';
end $$;

create or replace function public.update_series_from(
 p_series uuid, p_from date, p_title text, p_start time, p_duration integer, p_late integer, p_room text, p_description text
) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.lecture_series; n integer;
begin
 select * into r from public.lecture_series where id=p_series for update;
 if not found or not public.manages_kind(r.course_id,r.kind) then raise exception 'FORBIDDEN'; end if;
 update public.lecture_sessions set title=btrim(p_title),
  scheduled_at=public.local_to_utc(occurrence_date,p_start,r.timezone),
  duration_minutes=p_duration, late_after_minutes=p_late,
  room=nullif(btrim(p_room),''), description=nullif(btrim(p_description),'')
 where series_id=r.id and occurrence_date >= p_from and state='scheduled';
 get diagnostics n = row_count;
 if p_from <= r.starts_on then
  update public.lecture_series set title=btrim(p_title), start_time=p_start, duration_minutes=p_duration, late_after_minutes=p_late,
   room=nullif(btrim(p_room),''), description=nullif(btrim(p_description),'') where id=r.id;
 end if;
 insert into public.audit_logs(actor_id,action,resource,resource_id,details)
 values(auth.uid(),'SERIES_UPDATED','lecture_series',r.id::text,jsonb_build_object('from',p_from,'lectures',n));
 return n;
exception when check_violation then raise exception 'INVALID_INPUT';
end $$;

create or replace function public.cancel_series_from(p_series uuid, p_from date) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.lecture_series; n integer;
begin
 select * into r from public.lecture_series where id=p_series for update;
 if not found or not public.manages_kind(r.course_id,r.kind) then raise exception 'FORBIDDEN'; end if;
 update public.lecture_sessions set state='cancelled', qr_version=qr_version+1
 where series_id=r.id and occurrence_date >= p_from and state='scheduled';
 get diagnostics n = row_count;
 update public.lecture_series set ends_on=greatest(starts_on, p_from - 1) where id=r.id;
 insert into public.audit_logs(actor_id,action,resource,resource_id,details)
 values(auth.uid(),'SERIES_CANCELLED','lecture_series',r.id::text,jsonb_build_object('from',p_from,'lectures',n));
 return n;
end $$;

create or replace function public.adjust_attendance(p_record uuid,p_status public.attendance_status,p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.attendance_records;
begin
 select * into a from public.attendance_records where id=p_record for update;
 if not found or not exists(select 1 from public.lecture_sessions where id=a.session_id and public.manages_kind(course_id,kind)) then raise exception 'FORBIDDEN'; end if;
 insert into public.attendance_adjustments(attendance_id,actor_id,old_status,new_status,reason) values(a.id,auth.uid(),a.status,p_status,p_reason);
 update public.attendance_records set status=p_status,method='adjustment' where id=a.id;
end $$;

create or replace function public.lecture_params(s public.lecture_sessions) returns jsonb
language sql stable security definer set search_path = '' as $$
 select jsonb_build_object('lecture_id',s.id,'course_id',s.course_id,'course_code',c.code,'course_name',c.name,
  'title',s.title,'kind',s.kind,'at',s.scheduled_at,'room',s.room,'closes_at',s.closes_at)
 from public.courses c where c.id=s.course_id
$$;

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
  perform public.notify(x.assistant_id,'lecture_reminder',public.lecture_params(s),'/assistant/lectures/'||s.id,'remind:'||s.id||':'||x.assistant_id)
  from public.course_assistants x where x.course_id=s.course_id and s.kind='section';
  n := n + 1;
 end loop;
 return n;
end $$;

create or replace function public.check_low_attendance(p_course uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare threshold integer; tz text; wk text; r record; below integer := 0; c public.courses;
begin
 select low_attendance_threshold, timezone into threshold, tz from public.system_settings where id;
 select * into c from public.courses where id=p_course;
 wk := to_char(now() at time zone coalesce(tz,'Africa/Cairo'), 'IYYY-IW');
 for r in
  select a.student_id, s.kind,
   round(100.0*count(*) filter (where a.status in ('present','late'))/nullif(count(*) filter (where a.status<>'excused'),0)) as rate,
   count(*) filter (where a.status<>'excused') as eligible
  from public.attendance_records a join public.lecture_sessions s on s.id=a.session_id
  where s.course_id=p_course and s.state='closed'
  group by a.student_id, s.kind
 loop
  if r.eligible >= 3 and r.rate < threshold then
   below := below + 1;
   perform public.notify(r.student_id,'attendance_low',
    jsonb_build_object('course_id',p_course,'course_code',c.code,'course_name',c.name,'rate',r.rate,'threshold',threshold,'kind',r.kind),
    '/student/courses/'||p_course, 'low:'||p_course||':'||r.kind||':'||r.student_id||':'||wk);
  end if;
 end loop;
 if below > 0 then
  perform public.notify(d.doctor_id,'attendance_low_course',
   jsonb_build_object('course_id',p_course,'course_code',c.code,'course_name',c.name,'count',below,'threshold',threshold),
   '/doctor/courses/'||p_course, 'lowcourse:'||p_course||':'||d.doctor_id||':'||wk)
  from public.doctor_course_assignments d where d.course_id=p_course;
 end if;
end $$;

create or replace function public.dashboard_stats() returns jsonb language sql stable security invoker set search_path = '' as $$
with eligible as (
 select a.*,s.course_id,s.title,s.scheduled_at,s.kind from public.attendance_records a
 join public.lecture_sessions s on s.id=a.session_id where s.state='closed'
), totals as (
 select count(*) filter(where status='present') as present,count(*) filter(where status='late') as late,
 count(*) filter(where status='absent') as absent,count(*) filter(where status='excused') as excused,
 round(100.0*count(*) filter(where status in ('present','late'))/nullif(count(*) filter(where status<>'excused'),0)) as percentage,
 round(100.0*count(*) filter(where kind='lecture' and status in ('present','late'))/nullif(count(*) filter(where kind='lecture' and status<>'excused'),0)) as lecture_percentage,
 round(100.0*count(*) filter(where kind='section' and status in ('present','late'))/nullif(count(*) filter(where kind='section' and status<>'excused'),0)) as section_percentage,
 count(*) filter(where kind='section') as section_records from eligible
), lectures as (
 select s.id,s.title as name,count(a.id) filter(where a.status in ('present','late')) as attended,
 count(a.id) filter(where a.status='absent') as absent
 from public.lecture_sessions s left join eligible a on a.session_id=s.id where s.state='closed'
 group by s.id order by s.scheduled_at desc limit 12
), weekly as (
 select to_char(date_trunc('week',scheduled_at at time zone (select timezone from public.system_settings where id)),'YYYY-MM-DD') as name,
 count(*) filter(where status in ('present','late')) as attended,count(*) filter(where status='absent') as absent
 from eligible group by date_trunc('week',scheduled_at at time zone (select timezone from public.system_settings where id)) order by date_trunc('week',scheduled_at at time zone (select timezone from public.system_settings where id)) desc limit 8
), comparison as (
 select c.name,count(e.id) filter(where e.status in ('present','late')) as attended,
 count(e.id) filter(where e.status='absent') as absent,
 count(e.id) filter(where e.kind='lecture' and e.status in ('present','late')) as lecture_attended,
 count(e.id) filter(where e.kind='lecture' and e.status='absent') as lecture_absent,
 count(e.id) filter(where e.kind='section' and e.status in ('present','late')) as section_attended,
 count(e.id) filter(where e.kind='section' and e.status='absent') as section_absent
 from public.courses c left join eligible e on e.course_id=c.id group by c.id order by c.name limit 30
), low as (
 select p.full_name as name,e.kind,round(100.0*count(*) filter(where e.status in ('present','late'))/nullif(count(*) filter(where e.status<>'excused'),0)) as percentage
 from eligible e join public.profiles p on p.id=e.student_id group by p.id,e.kind
 having 100.0*count(*) filter(where e.status in ('present','late'))/nullif(count(*) filter(where e.status<>'excused'),0)<(select low_attendance_threshold from public.system_settings where id) limit 25
)
select jsonb_build_object(
 'courses',(select count(*) from public.courses),
 'students',(select count(distinct student_id) from public.course_enrollments where approved),
 'lectures',(select count(*) from public.lecture_sessions where state<>'cancelled'),
 'today',(select count(*) from public.lecture_sessions where (scheduled_at at time zone (select timezone from public.system_settings))::date=(now() at time zone (select timezone from public.system_settings))::date and state<>'cancelled'),
 'active',(select count(*) from public.lecture_sessions where state='active' and not paused and closes_at>now()),
 'totals',(select to_jsonb(totals) from totals),
 'trend',coalesce((select jsonb_agg(lectures) from lectures),'[]'::jsonb),
 'weekly',coalesce((select jsonb_agg(weekly) from weekly),'[]'::jsonb),
 'comparison',coalesce((select jsonb_agg(comparison) from comparison),'[]'::jsonb),
 'low',coalesce((select jsonb_agg(low) from low),'[]'::jsonb)
)
$$;

create or replace function public.report_summary(p_filters jsonb default '{}') returns jsonb
language sql stable security invoker set search_path = '' as $$
with filtered as (
 select a.*,s.state,s.kind from public.attendance_records a
 join public.lecture_sessions s on s.id=a.session_id
 join public.courses c on c.id=s.course_id
 where s.state<>'cancelled'
 and (nullif(p_filters->>'course','') is null or c.id=(p_filters->>'course')::uuid)
 and (nullif(p_filters->>'student','') is null or a.student_id=(p_filters->>'student')::uuid)
 and (nullif(p_filters->>'lecture','') is null or s.id=(p_filters->>'lecture')::uuid)
 and (nullif(p_filters->>'department','') is null or c.department_id=(p_filters->>'department')::uuid)
 and (nullif(p_filters->>'status','') is null or a.status::text=p_filters->>'status')
 and (nullif(p_filters->>'kind','') is null or s.kind=p_filters->>'kind')
 and (nullif(p_filters->>'from','') is null or s.scheduled_at>=((p_filters->>'from')::date::timestamp at time zone (select timezone from public.system_settings where id)))
 and (nullif(p_filters->>'to','') is null or s.scheduled_at<(((p_filters->>'to')::date+1)::timestamp at time zone (select timezone from public.system_settings where id)))
)
select jsonb_build_object(
 'students',count(distinct student_id),'lectures',count(distinct session_id),
 'present',count(*) filter(where status='present'),
 'late',count(*) filter(where status='late'),
 'absent',count(*) filter(where status='absent'),
 'excused',count(*) filter(where status='excused'),
 'percentage',round(100.0*count(*) filter(where state='closed' and status in ('present','late'))/
 nullif(count(*) filter(where state='closed' and status<>'excused'),0)),
 'lecture_percentage',round(100.0*count(*) filter(where state='closed' and kind='lecture' and status in ('present','late'))/
 nullif(count(*) filter(where state='closed' and kind='lecture' and status<>'excused'),0)),
 'section_percentage',round(100.0*count(*) filter(where state='closed' and kind='section' and status in ('present','late'))/
 nullif(count(*) filter(where state='closed' and kind='section' and status<>'excused'),0))
) from filtered
$$;

create or replace function public.attendance_insights(p_course uuid default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
with settings as (
 select coalesce(low_attendance_threshold,75) as threshold, coalesce(timezone,'Africa/Cairo') as tz
 from public.system_settings where id
), eligible as (
 select a.student_id, a.status, s.course_id, s.id as session_id, s.scheduled_at, s.lecture_group, s.kind
 from public.attendance_records a join public.lecture_sessions s on s.id=a.session_id
 where s.state='closed' and (p_course is null or s.course_id=p_course)
), remaining as (
 select course_id, kind, count(distinct coalesce(lecture_group::text, id::text)) as n
 from public.lecture_sessions where state='scheduled' and scheduled_at > now() and (p_course is null or course_id=p_course)
 group by course_id, kind
), per_student as (
 select e.student_id, e.course_id, e.kind,
  count(*) filter (where e.status='present') as present,
  count(*) filter (where e.status='late') as late,
  count(*) filter (where e.status='absent') as absent,
  count(*) filter (where e.status='excused') as excused,
  count(*) filter (where e.status<>'excused') as eligible,
  count(*) filter (where e.status in ('present','late')) as attended
 from eligible e group by e.student_id, e.course_id, e.kind
), recent as (
 select student_id, course_id, kind, count(*) filter (where status='absent') as recent_absent
 from (
  select e.*, row_number() over (partition by e.student_id, e.course_id, e.kind order by e.scheduled_at desc) rn
  from eligible e where e.status<>'excused'
 ) x where rn <= 3 group by student_id, course_id, kind
), scored as (
 select p.*, coalesce(r.recent_absent,0) as recent_absent, coalesce(m.n,0) as remaining,
  round(100.0*p.attended/nullif(p.eligible,0)) as rate,
  round(100.0*(p.attended+coalesce(m.n,0))/nullif(p.eligible+coalesce(m.n,0),0)) as best_possible,
  (select threshold from settings) as threshold
 from per_student p
 left join recent r on r.student_id=p.student_id and r.course_id=p.course_id and r.kind=p.kind
 left join remaining m on m.course_id=p.course_id and m.kind=p.kind
), classified as (
 select s.*,
  case
   when s.eligible < 3 then 'insufficient'
   when s.rate < s.threshold then 'breach'
   when s.rate < s.threshold + 10 or s.recent_absent >= 2 then 'at_risk'
   else 'ok'
  end as status
 from scored s
), weekly as (
 select to_char(date_trunc('week', e.scheduled_at at time zone (select tz from settings)),'YYYY-MM-DD') as week,
  count(*) filter (where e.status='present') as present,
  count(*) filter (where e.status='late') as late,
  count(*) filter (where e.status='absent') as absent,
  round(100.0*count(*) filter (where e.status in ('present','late'))/nullif(count(*) filter (where e.status<>'excused'),0)) as rate
 from eligible e
 where e.scheduled_at >= now() - interval '12 weeks'
 group by 1 order by 1
), courses as (
 select c.id, c.code, c.name,
  count(distinct e.session_id) as lectures,
  count(*) filter (where e.status<>'excused') as eligible,
  round(100.0*count(*) filter (where e.status in ('present','late'))/nullif(count(*) filter (where e.status<>'excused'),0)) as rate,
  round(100.0*count(*) filter (where e.status='late')/nullif(count(*) filter (where e.status in ('present','late')),0)) as late_share,
  round(100.0*count(*) filter (where e.kind='lecture' and e.status in ('present','late'))/nullif(count(*) filter (where e.kind='lecture' and e.status<>'excused'),0)) as lecture_rate,
  round(100.0*count(*) filter (where e.kind='section' and e.status in ('present','late'))/nullif(count(*) filter (where e.kind='section' and e.status<>'excused'),0)) as section_rate,
  (select count(*) from classified k where k.course_id=c.id and k.status='breach') as breaches,
  (select count(*) from classified k where k.course_id=c.id and k.status='at_risk') as at_risk
 from public.courses c join eligible e on e.course_id=c.id
 group by c.id order by rate asc nulls last
), lectures as (
 select s.id, s.title, s.scheduled_at, c.code, s.kind,
  count(*) as roster,
  count(*) filter (where a.status='absent') as absent,
  round(100.0*count(*) filter (where a.status='absent')/nullif(count(*) filter (where a.status<>'excused'),0)) as absence_rate
 from eligible a join public.lecture_sessions s on s.id=a.session_id join public.courses c on c.id=s.course_id
 group by s.id, c.code, s.kind
 having count(*) >= 5 and 100.0*count(*) filter (where a.status='absent')/nullif(count(*) filter (where a.status<>'excused'),0) >= 40
 order by absence_rate desc, s.scheduled_at desc limit 10
), rejected as (
 -- Review signals: repeated rejected check-ins in the last 7 days (admins only, via RLS).
 select ev.student_id, count(*) as total,
  count(*) filter (where ev.code='INVALID_QR') as invalid_qr,
  count(*) filter (where ev.code in ('DEVICE_MISMATCH','DEVICE_IN_USE')) as device,
  max(ev.created_at) as last_at
 from public.attendance_security_events ev
 where ev.created_at >= now() - interval '7 days' and not ev.preview
 group by ev.student_id
 having count(*) >= 5 or count(*) filter (where ev.code='INVALID_QR') >= 3
 order by count(*) desc limit 25
)
select jsonb_build_object(
 'generated_at', now(),
 'threshold', (select threshold from settings),
 'totals', jsonb_build_object(
   'students', (select count(distinct student_id) from classified),
   'breach', (select count(*) from classified where status='breach'),
   'at_risk', (select count(*) from classified where status='at_risk'),
   'insufficient', (select count(*) from classified where status='insufficient'),
   'cannot_reach', (select count(*) from classified where status in ('breach','at_risk') and best_possible < threshold),
   'rate', (select round(100.0*count(*) filter (where status in ('present','late'))/nullif(count(*) filter (where status<>'excused'),0)) from eligible),
   'eligible', (select count(*) filter (where status<>'excused') from eligible)),
 'students', coalesce((select jsonb_agg(row_to_json(t) order by t.status, t.rate) from (
   select k.student_id, p.full_name, p.university_id, k.course_id, c.code as course_code, k.kind,
    k.eligible, k.present, k.late, k.absent, k.excused, k.rate, k.recent_absent, k.remaining, k.best_possible, k.status
   from classified k join public.profiles p on p.id=k.student_id join public.courses c on c.id=k.course_id
   where k.status in ('breach','at_risk') limit 300) t), '[]'::jsonb),
 'courses', coalesce((select jsonb_agg(row_to_json(c)) from courses c), '[]'::jsonb),
 'weekly', coalesce((select jsonb_agg(row_to_json(w)) from weekly w), '[]'::jsonb),
 'lectures', coalesce((select jsonb_agg(row_to_json(l)) from lectures l), '[]'::jsonb),
 'rejected', coalesce((select jsonb_agg(row_to_json(r)) from (
   select r.*, p.full_name, p.university_id from rejected r join public.profiles p on p.id=r.student_id) r), '[]'::jsonb)
)
$$;
