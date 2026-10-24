-- Weekly lectures with group time slots. Each slot is still a lecture session with its own
-- QR code and late window; slots of the same week share lecture_group. A student checks in
-- once per week (in any slot), and absences are written once, when the week's last slot ends.
alter table public.lecture_sessions add column if not exists week_number integer check (week_number between 1 and 60);
alter table public.lecture_sessions add column if not exists lecture_group uuid;
alter table public.lecture_sessions add column if not exists slot_number integer check (slot_number between 1 and 12);
create index if not exists lecture_sessions_group_idx on public.lecture_sessions(lecture_group) where lecture_group is not null;

-- Creates one session per start time; titles come from the app so they follow its language.
create or replace function public.create_lecture_week(p_course uuid,p_week integer,p_titles text[],p_slots timestamptz[],p_duration integer,p_late integer) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare g uuid := gen_random_uuid(); ids uuid[] := '{}'; new_id uuid; i integer;
begin
 if not public.manages_course(p_course) then raise exception 'FORBIDDEN'; end if;
 if p_week is null or p_week not between 1 and 60 then raise exception 'INVALID_INPUT'; end if;
 if coalesce(array_length(p_slots,1),0) not between 1 and 12 or array_length(p_titles,1) is distinct from array_length(p_slots,1) then
  raise exception 'INVALID_INPUT';
 end if;
 for i in 1..array_length(p_slots,1) loop
  insert into public.lecture_sessions(course_id,title,scheduled_at,duration_minutes,late_after_minutes,created_by,week_number,lecture_group,slot_number)
  values(p_course,p_titles[i],p_slots[i],p_duration,p_late,auth.uid(),p_week,g,i) returning id into new_id;
  ids := ids || new_id;
 end loop;
 return ids;
end $$;
revoke all on function public.create_lecture_week(uuid,integer,text[],timestamptz[],integer,integer) from public,anon;
grant execute on function public.create_lecture_week(uuid,integer,text[],timestamptz[],integer,integer) to authenticated;

-- Once no slot of a week is scheduled or running, every rostered student without any record
-- in that week is marked absent once, on the week's most recently closed slot.
create or replace function public.finalize_lecture_group(p_group uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
 if p_group is null then return; end if;
 if exists(select 1 from public.lecture_sessions where lecture_group=p_group and state in ('scheduled','active')) then return; end if;
 select id into target from public.lecture_sessions where lecture_group=p_group and state='closed' order by closed_at desc nulls last limit 1;
 if target is null then return; end if;
 insert into public.attendance_records(student_id,session_id,status,method)
 select distinct r.student_id,target,'absent'::public.attendance_status,'system'
 from public.session_roster r join public.lecture_sessions s on s.id=r.session_id
 where s.lecture_group=p_group
  and not exists(select 1 from public.attendance_records a join public.lecture_sessions s2 on s2.id=a.session_id
                 where s2.lecture_group=p_group and a.student_id=r.student_id)
 on conflict(student_id,session_id) do nothing;
end $$;
revoke all on function public.finalize_lecture_group(uuid) from public,anon,authenticated;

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
  n:=n+1;
 end loop;
 delete from public.rate_limits where window_start < now()-interval '1 day';
 return n;
end $$;
revoke all on function public.close_expired_sessions() from public,anon,authenticated;
grant execute on function public.close_expired_sessions() to service_role;

-- check_in: once per week for grouped slots (on top of device binding).
create or replace function public.check_in(p_student uuid,p_session uuid,p_version integer,p_expires timestamptz,p_preview boolean default false,p_device text default null,p_device_label text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions; a public.attendance_records; st public.attendance_status; active_status boolean; course_enabled boolean; bound text;
begin
 select * into s from public.lecture_sessions where id=p_session for update;
 if not found or s.state<>'active' or s.paused or s.closes_at<=clock_timestamp() then raise exception 'SESSION_CLOSED'; end if;
 if p_expires<=clock_timestamp() or s.qr_version<>p_version then raise exception 'INVALID_QR'; end if;

 select is_active into active_status from public.profiles where id=p_student and role='student';
 if active_status is not true or not exists(select 1 from auth.users where id=p_student and email_confirmed_at is not null) then
  raise exception 'FORBIDDEN';
 end if;

 select attendance_enabled into course_enabled from public.courses where id=s.course_id;
 if not coalesce(course_enabled, true) then
  raise exception 'COURSE_ATTENDANCE_DISABLED';
 end if;

 if not exists(select 1 from public.session_roster where session_id=s.id and student_id=p_student)
 or not exists(select 1 from public.course_enrollments where course_id=s.course_id and student_id=p_student and approved) then
  raise exception 'NOT_ENROLLED';
 end if;

 -- Device checks run on preview too, so the student learns before confirming.
 if p_device is not null then
  select device_hash into bound from public.student_devices where student_id=p_student;
  if bound is not null and bound<>p_device then raise exception 'DEVICE_MISMATCH'; end if;
  if bound is null and exists(select 1 from public.student_devices where device_hash=p_device) then
   raise exception 'DEVICE_IN_USE';
  end if;
 end if;

 if p_preview then return jsonb_build_object('title',s.title,'course',(select name from public.courses where id=s.course_id),'closes_at',s.closes_at); end if;
 if exists(select 1 from public.attendance_records where student_id=p_student and session_id=s.id) then raise exception 'ALREADY_RECORDED'; end if;
 if s.lecture_group is not null and exists(
  select 1 from public.attendance_records w join public.lecture_sessions o on o.id=w.session_id
  where o.lecture_group=s.lecture_group and w.student_id=p_student
 ) then raise exception 'ALREADY_RECORDED'; end if;

 if p_device is not null then
  insert into public.student_devices(student_id,device_hash,label) values(p_student,p_device,left(p_device_label,80))
  on conflict (student_id) do update set last_seen_at=clock_timestamp(), label=coalesce(excluded.label,public.student_devices.label);
 end if;

 st := case when clock_timestamp()>s.started_at+make_interval(mins=>s.late_after_minutes) then 'late'::public.attendance_status else 'present'::public.attendance_status end;
 insert into public.attendance_records(student_id,session_id,status,method) values(p_student,s.id,st,'qr') returning * into a;
 return to_jsonb(a);
exception when unique_violation then
 if exists(select 1 from public.student_devices where device_hash=p_device and student_id<>p_student) then raise exception 'DEVICE_IN_USE'; end if;
 raise exception 'ALREADY_RECORDED';
end $$;
revoke all on function public.check_in(uuid,uuid,integer,timestamptz,boolean,text,text) from public,anon,authenticated;
grant execute on function public.check_in(uuid,uuid,integer,timestamptz,boolean,text,text) to service_role;
