create extension if not exists pgcrypto with schema extensions;
create type public.app_role as enum ('admin','doctor','student');
create type public.attendance_status as enum ('present','late','absent','excused');
create type public.session_state as enum ('scheduled','active','closed','cancelled');

create table public.departments (id uuid primary key default gen_random_uuid(), name text not null unique);
create table public.academic_levels (id uuid primary key default gen_random_uuid(), name text not null unique);
create table public.academic_terms (id uuid primary key default gen_random_uuid(), name text not null unique, academic_year text not null);
create table public.profiles (
 id uuid primary key references auth.users on delete cascade,
 full_name text not null check(length(full_name) between 2 and 120),
 email text not null, university_id text not null unique,
 role public.app_role not null default 'student',
 department_id uuid references public.departments,
 academic_level_id uuid references public.academic_levels,
 locale text not null default 'en' check(locale in ('en','ar')),
 created_at timestamptz not null default now()
);
create table public.student_profiles (id uuid primary key references public.profiles on delete cascade);
create table public.doctor_profiles (id uuid primary key references public.profiles on delete cascade, image_url text);
create table public.courses (
 id uuid primary key default gen_random_uuid(), code text not null unique, name text not null,
 department_id uuid not null references public.departments,
 academic_level_id uuid not null references public.academic_levels,
 term_id uuid not null references public.academic_terms
);
create table public.doctor_course_assignments (
 doctor_id uuid references public.profiles, course_id uuid references public.courses on delete cascade,
 primary key(doctor_id,course_id)
);
create table public.course_enrollments (
 student_id uuid references public.profiles, course_id uuid references public.courses on delete cascade,
 approved boolean not null default true, created_at timestamptz not null default now(),
 primary key(student_id,course_id)
);
create table public.lecture_sessions (
 id uuid primary key default gen_random_uuid(), course_id uuid not null references public.courses,
 title text not null check(length(title) between 1 and 200), scheduled_at timestamptz not null,
 duration_minutes integer not null default 60 check(duration_minutes between 1 and 480),
 late_after_minutes integer not null default 10 check(late_after_minutes between 0 and 480),
 state public.session_state not null default 'scheduled', paused boolean not null default false,
 started_at timestamptz, closes_at timestamptz, closed_at timestamptz,
 qr_version integer not null default 0, created_by uuid not null references public.profiles,
 created_at timestamptz not null default now(),
 check(late_after_minutes <= duration_minutes)
);
-- Freeze the authorized roster when a lecture starts. Later enrollment changes do not rewrite history.
create table public.session_roster (
 session_id uuid references public.lecture_sessions on delete cascade,
 student_id uuid references public.profiles,
 primary key(session_id,student_id)
);
create table public.attendance_records (
 id uuid primary key default gen_random_uuid(), student_id uuid not null references public.profiles,
 session_id uuid not null references public.lecture_sessions,
 recorded_at timestamptz not null default clock_timestamp(),
 status public.attendance_status not null,
 method text not null check(method in ('qr','system','adjustment')),
 unique(student_id,session_id),
 foreign key(session_id,student_id) references public.session_roster(session_id,student_id)
);
create table public.attendance_adjustments (
 id uuid primary key default gen_random_uuid(), attendance_id uuid not null references public.attendance_records,
 actor_id uuid not null references public.profiles, old_status public.attendance_status,
 new_status public.attendance_status not null, reason text not null check(length(reason) between 5 and 1000),
 created_at timestamptz not null default now()
);
create table public.system_settings (
 id boolean primary key default true check(id),
 university_name text not null default 'Smart Attendance System',
 timezone text not null default 'Africa/Cairo',
 qr_ttl_seconds integer not null default 30 check(qr_ttl_seconds between 15 and 120)
);
insert into public.system_settings(id) values(true);
create table public.audit_logs (
 id bigint generated always as identity primary key, actor_id uuid,
 action text not null, resource text not null, resource_id text, details jsonb,
 created_at timestamptz not null default now()
);
create table public.rate_limits (key text primary key, window_start timestamptz not null, count integer not null);
create index on public.lecture_sessions(course_id,scheduled_at desc);
create index on public.attendance_records(session_id,status);
create index on public.attendance_records(student_id,recorded_at desc);
create index on public.course_enrollments(course_id);
create index on public.doctor_course_assignments(course_id);
create index on public.session_roster(student_id);
create index on public.audit_logs(created_at desc);

create function public.current_role() returns public.app_role language sql stable security definer set search_path = '' as $$
 select role from public.profiles where id = auth.uid()
$$;
create function public.manages_course(p_course uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select coalesce(public.current_role() = 'admin' or (public.current_role() = 'doctor' and exists(
 select 1 from public.doctor_course_assignments where doctor_id = auth.uid() and course_id = p_course)),false)
$$;
create function public.can_read_course(p_course uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select public.manages_course(p_course) or exists(select 1 from public.course_enrollments where student_id = auth.uid() and course_id = p_course and approved)
$$;
create function public.can_read_student(p_student uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select p_student = auth.uid() or public.current_role() = 'admin' or exists (
 select 1 from public.course_enrollments e join public.doctor_course_assignments a using(course_id)
 where e.student_id=p_student and a.doctor_id=auth.uid() and public.current_role()='doctor')
$$;
create function public.handle_signup() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 insert into public.profiles(id,full_name,email,university_id,department_id,academic_level_id)
 values(new.id, new.raw_user_meta_data->>'full_name',new.email,new.raw_user_meta_data->>'university_id',
 (new.raw_user_meta_data->>'department_id')::uuid,(new.raw_user_meta_data->>'academic_level_id')::uuid);
 insert into public.student_profiles(id) values(new.id);
 return new;
end $$;
create trigger auth_user_created after insert on auth.users for each row execute function public.handle_signup();

do $$ declare t text; begin
 foreach t in array array['departments','academic_levels','academic_terms','profiles','student_profiles','doctor_profiles','courses','doctor_course_assignments','course_enrollments','lecture_sessions','session_roster','attendance_records','attendance_adjustments','system_settings','audit_logs','rate_limits']
 loop execute format('alter table public.%I enable row level security', t); end loop;
end $$;
create policy profile_read on public.profiles for select to authenticated using(public.can_read_student(id));
create policy student_profile_read on public.student_profiles for select to authenticated using(public.can_read_student(id));
create policy doctor_profile_read on public.doctor_profiles for select to authenticated using(id=auth.uid() or public.current_role()='admin');
create policy course_read on public.courses for select to authenticated using(public.can_read_course(id));
create policy assignment_read on public.doctor_course_assignments for select to authenticated using(public.can_read_course(course_id));
create policy enrollment_read on public.course_enrollments for select to authenticated using(student_id=auth.uid() or public.manages_course(course_id));
create policy session_read on public.lecture_sessions for select to authenticated using(public.can_read_course(course_id));
create policy roster_read on public.session_roster for select to authenticated using(student_id=auth.uid() or exists(select 1 from public.lecture_sessions s where s.id=session_id and public.manages_course(s.course_id)));
create policy attendance_read on public.attendance_records for select to authenticated using(student_id=auth.uid() or exists(select 1 from public.lecture_sessions s where s.id=session_id and public.manages_course(s.course_id)));
create policy adjustments_read on public.attendance_adjustments for select to authenticated using(exists(select 1 from public.attendance_records a where a.id=attendance_id));
create policy settings_read on public.system_settings for select to authenticated using(true);
create policy audit_read on public.audit_logs for select to authenticated using(public.current_role()='admin');
do $$ declare t text; begin
 foreach t in array array['departments','academic_levels','academic_terms'] loop
 execute format('create policy lookup_read on public.%I for select to anon, authenticated using(true)',t);
 end loop;
 foreach t in array array['departments','academic_levels','academic_terms','courses','doctor_course_assignments','course_enrollments','system_settings'] loop
 execute format('create policy admin_write on public.%I for all to authenticated using(public.current_role()=''admin'') with check(public.current_role()=''admin'')',t);
 end loop;
end $$;
-- No client INSERT/UPDATE/DELETE policies exist for attendance, roles, sessions, or audit.
create function public.audit_change() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 insert into public.audit_logs(actor_id,action,resource,details) values(auth.uid(),tg_op,tg_table_name,jsonb_build_object('old',case when tg_op <> 'INSERT' then to_jsonb(old) end,'new',case when tg_op <> 'DELETE' then to_jsonb(new) end));
 return coalesce(new,old);
end $$;
do $$ declare t text; begin
 foreach t in array array['profiles','courses','departments','academic_levels','academic_terms','doctor_course_assignments','course_enrollments','system_settings','lecture_sessions','attendance_adjustments'] loop
 execute format('create trigger audit_mutation after insert or update or delete on public.%I for each row execute function public.audit_change()',t);
 end loop;
end $$;
create function public.validate_membership() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if tg_table_name='doctor_course_assignments' then
  if not exists(select 1 from public.profiles where id=new.doctor_id and role='doctor') then raise exception 'INVALID_INPUT'; end if;
 else
  if not exists(select 1 from public.profiles where id=new.student_id and role='student') then raise exception 'INVALID_INPUT'; end if;
 end if;
 return new;
end $$;
create trigger valid_doctor before insert or update on public.doctor_course_assignments for each row execute function public.validate_membership();
create trigger valid_student before insert or update on public.course_enrollments for each row execute function public.validate_membership();

create function public.create_lecture(p_course uuid,p_title text,p_scheduled timestamptz,p_duration integer,p_late integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare result uuid;
begin
 if not public.manages_course(p_course) then raise exception 'FORBIDDEN'; end if;
 insert into public.lecture_sessions(course_id,title,scheduled_at,duration_minutes,late_after_minutes,created_by)
 values(p_course,p_title,p_scheduled,p_duration,p_late,auth.uid()) returning id into result;
 return result;
end $$;
create function public.transition_session(p_session uuid,p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions;
begin
 select * into s from public.lecture_sessions where id=p_session for update;
 if not found or not public.manages_course(s.course_id) then raise exception 'FORBIDDEN'; end if;
 if p_action='start' and s.state='scheduled' then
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
-- Called only by the trusted server after signature verification; never callable by browser roles.
create function public.check_in(p_student uuid,p_session uuid,p_version integer,p_expires timestamptz,p_preview boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions; a public.attendance_records; st public.attendance_status;
begin
 select * into s from public.lecture_sessions where id=p_session for update;
 if not found or s.state<>'active' or s.paused or s.closes_at<=clock_timestamp() then raise exception 'SESSION_CLOSED'; end if;
 if p_expires<=clock_timestamp() or s.qr_version<>p_version then raise exception 'INVALID_QR'; end if;
 if not exists(select 1 from public.profiles where id=p_student and role='student')
 or not exists(select 1 from auth.users where id=p_student and email_confirmed_at is not null) then raise exception 'FORBIDDEN'; end if;
 if not exists(select 1 from public.session_roster where session_id=s.id and student_id=p_student)
 or not exists(select 1 from public.course_enrollments where course_id=s.course_id and student_id=p_student and approved) then raise exception 'NOT_ENROLLED'; end if;
 if p_preview then return jsonb_build_object('title',s.title,'course',(select name from public.courses where id=s.course_id),'closes_at',s.closes_at); end if;
 if exists(select 1 from public.attendance_records where student_id=p_student and session_id=s.id) then raise exception 'ALREADY_RECORDED'; end if;
 st := case when clock_timestamp()>s.started_at+make_interval(mins=>s.late_after_minutes) then 'late'::public.attendance_status else 'present'::public.attendance_status end;
 insert into public.attendance_records(student_id,session_id,status,method) values(p_student,s.id,st,'qr') returning * into a;
 return to_jsonb(a);
exception when unique_violation then raise exception 'ALREADY_RECORDED';
end $$;
create function public.adjust_attendance(p_record uuid,p_status public.attendance_status,p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.attendance_records;
begin
 select * into a from public.attendance_records where id=p_record for update;
 if not found or not exists(select 1 from public.lecture_sessions where id=a.session_id and public.manages_course(course_id)) then raise exception 'FORBIDDEN'; end if;
 insert into public.attendance_adjustments(attendance_id,actor_id,old_status,new_status,reason) values(a.id,auth.uid(),a.status,p_status,p_reason);
 update public.attendance_records set status=p_status,method='adjustment' where id=a.id;
end $$;
create function public.update_my_profile(p_name text,p_locale text) returns void language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED'; end if;
 update public.profiles set full_name=p_name,locale=p_locale where id=auth.uid();
end $$;
create function public.set_user_role(p_user uuid,p_role public.app_role) returns void language plpgsql security definer set search_path = '' as $$
begin
 if public.current_role() is distinct from 'admin'::public.app_role or auth.uid()=p_user then raise exception 'FORBIDDEN'; end if;
 if exists(select 1 from public.doctor_course_assignments where doctor_id=p_user) or exists(select 1 from public.course_enrollments where student_id=p_user) then raise exception 'INVALID_INPUT'; end if;
 update public.profiles set role=p_role where id=p_user;
 delete from public.student_profiles where id=p_user;
 delete from public.doctor_profiles where id=p_user;
 if p_role='student' then insert into public.student_profiles(id) values(p_user); end if;
 if p_role='doctor' then insert into public.doctor_profiles(id) values(p_user); end if;
end $$;
create function public.take_rate_limit(p_key text,p_limit integer) returns boolean language plpgsql security definer set search_path = '' as $$
declare c integer;
begin
 insert into public.rate_limits as r values(p_key,date_trunc('minute',clock_timestamp()),1)
 on conflict(key) do update set
 count=case when r.window_start=date_trunc('minute',clock_timestamp()) then r.count+1 else 1 end,
 window_start=date_trunc('minute',clock_timestamp()) returning count into c;
 return c<=p_limit;
end $$;
revoke all on all functions in schema public from public,anon,authenticated;
grant execute on function public.current_role(),public.manages_course(uuid),public.can_read_course(uuid),public.can_read_student(uuid) to authenticated;
grant execute on function public.create_lecture(uuid,text,timestamptz,integer,integer),public.transition_session(uuid,text),public.adjust_attendance(uuid,public.attendance_status,text),public.update_my_profile(text,text),public.set_user_role(uuid,public.app_role) to authenticated;
grant execute on function public.check_in(uuid,uuid,integer,timestamptz,boolean),public.take_rate_limit(text,integer) to service_role;
grant select on public.departments,public.academic_levels,public.academic_terms to anon;
grant select on all tables in schema public to authenticated;
grant insert,update,delete on public.departments,public.academic_levels,public.academic_terms,public.courses,public.doctor_course_assignments,public.course_enrollments,public.system_settings to authenticated;
alter publication supabase_realtime add table public.attendance_records;
alter publication supabase_realtime add table public.lecture_sessions;
