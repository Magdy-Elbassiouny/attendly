-- Review signals for the QR check-in flow: every rejected check-in is recorded with its reason.
-- No IP addresses, locations or device fingerprints are stored; events are never used to penalise
-- anyone automatically. Only admins can read them; the server writes them with the service role.
create table if not exists public.attendance_security_events (
 id bigint generated always as identity primary key,
 student_id uuid references public.profiles(id) on delete cascade,
 session_id uuid references public.lecture_sessions(id) on delete set null,
 code text not null check (code in ('INVALID_QR','SESSION_CLOSED','NOT_ENROLLED','FORBIDDEN','ALREADY_RECORDED',
   'DEVICE_MISMATCH','DEVICE_IN_USE','COURSE_ATTENDANCE_DISABLED','RATE_LIMIT','ACCOUNT_DEACTIVATED','OTHER')),
 preview boolean not null default false,
 created_at timestamptz not null default now()
);
create index if not exists attendance_security_events_student_idx on public.attendance_security_events(student_id, created_at desc);
create index if not exists attendance_security_events_created_idx on public.attendance_security_events(created_at desc);
alter table public.attendance_security_events enable row level security;
drop policy if exists security_events_admin_read on public.attendance_security_events;
create policy security_events_admin_read on public.attendance_security_events for select to authenticated
 using (public.current_role() in ('admin','super_admin'));
grant select on public.attendance_security_events to authenticated;
grant insert on public.attendance_security_events to service_role;

-- Events older than 90 days are pruned by the daily expiry job.
create or replace function public.prune_security_events() returns integer
language sql security definer set search_path = '' as $$
 with gone as (delete from public.attendance_security_events where created_at < now() - interval '90 days' returning 1)
 select count(*)::integer from gone;
$$;
revoke all on function public.prune_security_events() from public,anon,authenticated;
grant execute on function public.prune_security_events() to service_role;
