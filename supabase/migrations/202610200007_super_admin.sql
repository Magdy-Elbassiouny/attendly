-- Super Admin account activation, course attendance configuration, and system policies
alter table public.profiles add column if not exists is_active boolean not null default true;
alter table public.courses add column if not exists attendance_enabled boolean not null default true;
alter table public.courses add column if not exists created_at timestamptz not null default now();

alter table public.system_settings add column if not exists default_session_duration_minutes integer not null default 60 check(default_session_duration_minutes between 15 and 300);
alter table public.system_settings add column if not exists default_late_threshold_minutes integer not null default 10 check(default_late_threshold_minutes between 1 and 60);
alter table public.system_settings add column if not exists low_attendance_threshold integer not null default 75 check(low_attendance_threshold between 1 and 100);
alter table public.system_settings add column if not exists registration_enabled boolean not null default true;
alter table public.system_settings add column if not exists brand_name text not null default 'Attendly';
alter table public.system_settings add column if not exists course_attendance_default boolean not null default true;

-- Update course management check to include super_admin
create or replace function public.manages_course(p_course uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select coalesce(public.current_role() in ('admin', 'super_admin') or (public.current_role() = 'doctor' and exists(
 select 1 from public.doctor_course_assignments where doctor_id = auth.uid() and course_id = p_course)),false)
$$;

-- Update student readability to include super_admin
create or replace function public.can_read_student(p_student uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select p_student = auth.uid() or public.current_role() in ('admin', 'super_admin') or exists (
 select 1 from public.course_enrollments e join public.doctor_course_assignments a using(course_id)
 where e.student_id=p_student and a.doctor_id=auth.uid() and public.current_role()='doctor')
$$;

-- Update RLS policies to include super_admin
drop policy if exists doctor_profile_read on public.doctor_profiles;
create policy doctor_profile_read on public.doctor_profiles for select to authenticated using(id=auth.uid() or public.current_role() in ('admin', 'super_admin'));

drop policy if exists audit_read on public.audit_logs;
create policy audit_read on public.audit_logs for select to authenticated using(public.current_role() in ('admin', 'super_admin'));

do $$ declare t text; begin
 foreach t in array array['departments','academic_levels','academic_terms','courses','doctor_course_assignments','course_enrollments','system_settings'] loop
  execute format('drop policy if exists admin_write on public.%I', t);
  execute format('create policy admin_write on public.%I for all to authenticated using(public.current_role() in (''admin'',''super_admin'')) with check(public.current_role() in (''admin'',''super_admin''))', t);
 end loop;
end $$;

-- Update set_user_role with hierarchy and verification checks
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

 if exists(select 1 from public.doctor_course_assignments where doctor_id=p_user) or exists(select 1 from public.course_enrollments where student_id=p_user) then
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

-- Administrative user activation toggle
create or replace function public.toggle_user_active(p_user uuid, p_active boolean) returns void language plpgsql security definer set search_path = '' as $$
declare
 cur_role public.app_role;
 target_role public.app_role;
begin
 cur_role := public.current_role();
 if cur_role not in ('admin', 'super_admin') or auth.uid() = p_user then
  raise exception 'FORBIDDEN';
 end if;

 select role into target_role from public.profiles where id = p_user;
 if not found then raise exception 'NOT_FOUND'; end if;

 if target_role in ('admin', 'super_admin') and cur_role <> 'super_admin' then
  raise exception 'FORBIDDEN';
 end if;

 update public.profiles set is_active = p_active where id = p_user;

 insert into public.audit_logs(actor_id, action, resource, resource_id, details)
 values(auth.uid(), case when p_active then 'USER_ACTIVATED' else 'USER_DEACTIVATED' end, 'profiles', p_user::text, jsonb_build_object('active', p_active, 'target_role', target_role));
end $$;

-- Update transition_session to support course attendance enablement check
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
  insert into public.attendance_records(student_id,session_id,status,method)
  select student_id,s.id,'absent','system' from public.session_roster where session_id=s.id on conflict(student_id,session_id) do nothing;
 elsif p_action='cancel' and s.state in ('scheduled','active') then
  update public.lecture_sessions set state='cancelled',qr_version=qr_version+1 where id=s.id;
 else raise exception 'INVALID_TRANSITION';
 end if;
end $$;

-- Update check_in to verify student is active and course attendance is enabled
create or replace function public.check_in(p_student uuid,p_session uuid,p_version integer,p_expires timestamptz,p_preview boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions; a public.attendance_records; st public.attendance_status; active_status boolean; course_enabled boolean;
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

 if p_preview then return jsonb_build_object('title',s.title,'course',(select name from public.courses where id=s.course_id),'closes_at',s.closes_at); end if;
 if exists(select 1 from public.attendance_records where student_id=p_student and session_id=s.id) then raise exception 'ALREADY_RECORDED'; end if;
 
 st := case when clock_timestamp()>s.started_at+make_interval(mins=>s.late_after_minutes) then 'late'::public.attendance_status else 'present'::public.attendance_status end;
 insert into public.attendance_records(student_id,session_id,status,method) values(p_student,s.id,st,'qr') returning * into a;
 return to_jsonb(a);
exception when unique_violation then raise exception 'ALREADY_RECORDED';
end $$;

-- Update registration policy to check registration_enabled
create or replace function public.handle_signup() returns trigger language plpgsql security definer set search_path = '' as $$
declare reg_enabled boolean;
begin
 select registration_enabled into reg_enabled from public.system_settings where id = true;
 if reg_enabled is false then raise exception 'REGISTRATION_DISABLED'; end if;

 if not exists(
  select 1 from public.system_settings
  where lower(split_part(new.email,'@',2))=any(allowed_email_domains)
 ) then raise exception 'INVALID_INPUT'; end if;

 insert into public.profiles(id,full_name,email,university_id,department_id,academic_level_id,role,is_active)
 values(new.id,new.raw_user_meta_data->>'full_name',new.email,new.raw_user_meta_data->>'university_id',
 (new.raw_user_meta_data->>'department_id')::uuid,(new.raw_user_meta_data->>'academic_level_id')::uuid,'student',true);
 insert into public.student_profiles(id) values(new.id);
 return new;
end $$;

-- Super Admin Statistics function
create or replace function public.super_admin_stats(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
 res jsonb;
 cur_role public.app_role;
begin
 cur_role := public.current_role();
 if cur_role not in ('admin', 'super_admin') then raise exception 'FORBIDDEN'; end if;

 with eligible as (
  select a.*, s.course_id, s.title, s.scheduled_at, c.department_id, c.name as course_name, c.code as course_code
  from public.attendance_records a
  join public.lecture_sessions s on s.id=a.session_id
  join public.courses c on c.id=s.course_id
  where s.state='closed'
 ),
 kpi as (
  select
   (select count(*) from public.profiles where role='doctor') as total_doctors,
   (select count(distinct p.id) from public.profiles p where p.role='doctor' and p.is_active and (
     exists(select 1 from public.doctor_course_assignments a where a.doctor_id=p.id) or
     exists(select 1 from public.lecture_sessions ls where ls.created_by=p.id and ls.scheduled_at >= now() - interval '30 days')
   )) as active_doctors,
   (select count(distinct id) from public.profiles where role='student') as total_students,
   (select count(distinct ce.student_id) from public.course_enrollments ce
    join public.courses c on c.id=ce.course_id
    where ce.approved and c.attendance_enabled) as students_in_active_courses,
   (select count(*) from public.courses) as total_courses,
   (select count(*) from public.courses where attendance_enabled) as courses_attendance_enabled,
   (select count(*) from public.lecture_sessions where state<>'cancelled') as total_lectures,
   (select count(*) from public.lecture_sessions
    where (scheduled_at at time zone (select timezone from public.system_settings))::date=(now() at time zone (select timezone from public.system_settings))::date
    and state<>'cancelled') as today_lectures,
   (select count(*) from public.lecture_sessions where state='active' and not paused and closes_at>clock_timestamp()) as active_qr_sessions,
   (select count(*) from public.attendance_records) as total_attendance_records,
   coalesce((select round(100.0*count(*) filter(where status in ('present','late'))/nullif(count(*) filter(where status<>'excused'),0)) from eligible), 0) as overall_attendance_rate
 ),
 daily as (
  select to_char(date_trunc('day', scheduled_at), 'YYYY-MM-DD') as date,
   count(*) filter(where status='present') as present,
   count(*) filter(where status='late') as late,
   count(*) filter(where status='absent') as absent
  from eligible
  where scheduled_at >= now() - (p_days || ' days')::interval
  group by date_trunc('day', scheduled_at)
  order by date_trunc('day', scheduled_at) asc
 ),
 weekly as (
  select to_char(date_trunc('week', scheduled_at), 'YYYY-MM-DD') as week,
   count(*) as sessions,
   count(*) filter(where status in ('present','late')) as attended
  from eligible
  where scheduled_at >= now() - interval '12 weeks'
  group by date_trunc('week', scheduled_at)
  order by date_trunc('week', scheduled_at) asc
 ),
 monthly as (
  select to_char(date_trunc('month', scheduled_at), 'YYYY-MM') as month,
   round(100.0*count(*) filter(where status in ('present','late'))/nullif(count(*) filter(where status<>'excused'),0)) as rate
  from eligible
  where scheduled_at >= now() - interval '12 months'
  group by date_trunc('month', scheduled_at)
  order by date_trunc('month', scheduled_at) asc
 ),
 status_counts as (
  select
   count(*) filter(where status='present') as present,
   count(*) filter(where status='late') as late,
   count(*) filter(where status='absent') as absent,
   count(*) filter(where status='excused') as excused
  from eligible
  where scheduled_at >= now() - (p_days || ' days')::interval
 ),
 student_reg as (
  select to_char(date_trunc('day', created_at), 'YYYY-MM-DD') as date, count(*) as count
  from public.profiles where role='student' and created_at >= now() - (p_days || ' days')::interval
  group by date_trunc('day', created_at) order by date_trunc('day', created_at) asc
 ),
 doctor_reg as (
  select to_char(date_trunc('day', created_at), 'YYYY-MM-DD') as date, count(*) as count
  from public.profiles where role='doctor' and created_at >= now() - (p_days || ' days')::interval
  group by date_trunc('day', created_at) order by date_trunc('day', created_at) asc
 ),
 active_courses as (
  select c.id, c.name, c.code, count(distinct e.session_id) as sessions, count(e.id) filter(where e.status in ('present','late')) as attended
  from public.courses c
  left join eligible e on e.course_id = c.id
  group by c.id order by attended desc limit 10
 ),
 dept_stats as (
  select d.id, d.name,
   count(e.id) as total_records,
   coalesce(round(100.0*count(e.id) filter(where e.status in ('present','late'))/nullif(count(e.id) filter(where e.status<>'excused'),0)), 0) as attendance_rate
  from public.departments d
  left join eligible e on e.department_id = d.id
  group by d.id order by d.name asc
 )
 select jsonb_build_object(
  'kpi', (select to_jsonb(kpi) from kpi),
  'daily', coalesce((select jsonb_agg(daily) from daily), '[]'::jsonb),
  'weekly', coalesce((select jsonb_agg(weekly) from weekly), '[]'::jsonb),
  'monthly', coalesce((select jsonb_agg(monthly) from monthly), '[]'::jsonb),
  'status_distribution', (select to_jsonb(status_counts) from status_counts),
  'student_registrations', coalesce((select jsonb_agg(student_reg) from student_reg), '[]'::jsonb),
  'doctor_registrations', coalesce((select jsonb_agg(doctor_reg) from doctor_reg), '[]'::jsonb),
  'active_courses', coalesce((select jsonb_agg(active_courses) from active_courses), '[]'::jsonb),
  'department_attendance', coalesce((select jsonb_agg(dept_stats) from dept_stats), '[]'::jsonb)
 ) into res;

 return res;
end $$;

grant execute on function public.toggle_user_active(uuid, boolean), public.super_admin_stats(integer) to authenticated;
