-- Lecturers can switch attendance (and so student registration) on or off for courses they
-- teach; super admins keep doing it from the Courses page. Audited.
create or replace function public.set_course_attendance(p_course uuid, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
 if p_enabled is null or not public.manages_course(p_course) then raise exception 'FORBIDDEN'; end if;
 update public.courses set attendance_enabled=p_enabled where id=p_course;
 if not found then raise exception 'INVALID_INPUT'; end if;
 insert into public.audit_logs(actor_id,action,resource,resource_id,details)
 values(auth.uid(),case when p_enabled then 'COURSE_ATTENDANCE_ENABLED' else 'COURSE_ATTENDANCE_DISABLED' end,
  'courses',p_course::text,jsonb_build_object('attendance_enabled',p_enabled));
end $$;
revoke all on function public.set_course_attendance(uuid,boolean) from public,anon;
grant execute on function public.set_course_attendance(uuid,boolean) to authenticated;
