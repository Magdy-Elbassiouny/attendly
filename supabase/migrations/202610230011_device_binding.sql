-- Device binding: a student's account is tied to the first device it checks in from,
-- and a device can only be linked to one student. Admins can reset the link.
create table if not exists public.student_devices (
 student_id uuid primary key references public.profiles(id) on delete cascade,
 device_hash text not null,
 label text,
 bound_at timestamptz not null default now(),
 last_seen_at timestamptz not null default now()
);
create unique index if not exists student_devices_device_hash_key on public.student_devices(device_hash);
alter table public.student_devices enable row level security;
drop policy if exists student_devices_admin_read on public.student_devices;
create policy student_devices_admin_read on public.student_devices for select to authenticated
 using (public.current_role() in ('admin','super_admin'));
drop policy if exists student_devices_own_read on public.student_devices;
create policy student_devices_own_read on public.student_devices for select to authenticated
 using (student_id = auth.uid());
grant select on public.student_devices to authenticated;

-- check_in gains the device; the old 5-argument version is replaced.
drop function if exists public.check_in(uuid,uuid,integer,timestamptz,boolean);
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

-- Lets an admin unlink a student's device (e.g. a new phone); audited.
create or replace function public.reset_student_device(p_student uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare old public.student_devices;
begin
 if public.current_role() not in ('admin','super_admin') then raise exception 'FORBIDDEN'; end if;
 delete from public.student_devices where student_id=p_student returning * into old;
 if found then
  insert into public.audit_logs(actor_id,action,resource,resource_id,details)
  values(auth.uid(),'DEVICE_RESET','student_devices',p_student::text,jsonb_build_object('label',old.label,'bound_at',old.bound_at));
 end if;
end $$;
revoke all on function public.reset_student_device(uuid) from public,anon;
grant execute on function public.reset_student_device(uuid) to authenticated;

-- A student on a new phone asks to move their account to it; an admin approves or rejects.
create table if not exists public.device_change_requests (
 id uuid primary key default gen_random_uuid(),
 student_id uuid not null references public.profiles(id) on delete cascade,
 device_hash text not null,
 label text,
 reason text,
 status text not null default 'pending' check (status in ('pending','approved','rejected')),
 created_at timestamptz not null default now(),
 decided_at timestamptz,
 decided_by uuid references public.profiles(id) on delete set null
);
create unique index if not exists device_change_requests_one_pending on public.device_change_requests(student_id) where status='pending';
alter table public.device_change_requests enable row level security;
drop policy if exists device_requests_admin_read on public.device_change_requests;
create policy device_requests_admin_read on public.device_change_requests for select to authenticated
 using (public.current_role() in ('admin','super_admin'));
drop policy if exists device_requests_own_read on public.device_change_requests;
create policy device_requests_own_read on public.device_change_requests for select to authenticated
 using (student_id = auth.uid());
grant select on public.device_change_requests to authenticated;

-- Called by the server with the device hash from the student's cookie (never from the client).
create or replace function public.request_device_change(p_student uuid,p_device text,p_label text default null,p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare bound text;
begin
 if not exists(select 1 from public.profiles where id=p_student and role='student' and is_active) then raise exception 'FORBIDDEN'; end if;
 select device_hash into bound from public.student_devices where student_id=p_student;
 if bound is null or bound=p_device then raise exception 'INVALID_INPUT'; end if;
 if exists(select 1 from public.student_devices where device_hash=p_device) then raise exception 'DEVICE_IN_USE'; end if;
 delete from public.device_change_requests where student_id=p_student and status='pending';
 insert into public.device_change_requests(student_id,device_hash,label,reason)
 values(p_student,p_device,left(p_label,80),nullif(left(btrim(p_reason),500),''));
end $$;
revoke all on function public.request_device_change(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.request_device_change(uuid,text,text,text) to service_role;

create or replace function public.decide_device_request(p_request uuid,p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.device_change_requests;
begin
 if public.current_role() not in ('admin','super_admin') then raise exception 'FORBIDDEN'; end if;
 select * into r from public.device_change_requests where id=p_request and status='pending' for update;
 if not found then raise exception 'INVALID_INPUT'; end if;
 if p_approve then
  if exists(select 1 from public.student_devices where device_hash=r.device_hash and student_id<>r.student_id) then
   raise exception 'DEVICE_IN_USE';
  end if;
  insert into public.student_devices(student_id,device_hash,label) values(r.student_id,r.device_hash,r.label)
  on conflict (student_id) do update set device_hash=excluded.device_hash,label=excluded.label,bound_at=now(),last_seen_at=now();
 end if;
 update public.device_change_requests set status=case when p_approve then 'approved' else 'rejected' end,
  decided_at=now(),decided_by=auth.uid() where id=r.id;
 insert into public.audit_logs(actor_id,action,resource,resource_id,details)
 values(auth.uid(),case when p_approve then 'DEVICE_REQUEST_APPROVED' else 'DEVICE_REQUEST_REJECTED' end,
  'device_change_requests',r.id::text,jsonb_build_object('student_id',r.student_id,'label',r.label));
end $$;
revoke all on function public.decide_device_request(uuid,boolean) from public,anon;
grant execute on function public.decide_device_request(uuid,boolean) to authenticated;

-- Resetting a device also clears any pending request for that student.
create or replace function public.reset_student_device(p_student uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare old public.student_devices;
begin
 if public.current_role() not in ('admin','super_admin') then raise exception 'FORBIDDEN'; end if;
 delete from public.student_devices where student_id=p_student returning * into old;
 delete from public.device_change_requests where student_id=p_student and status='pending';
 if old.student_id is not null then
  insert into public.audit_logs(actor_id,action,resource,resource_id,details)
  values(auth.uid(),'DEVICE_RESET','student_devices',p_student::text,jsonb_build_object('label',old.label,'bound_at',old.bound_at));
 end if;
end $$;
