-- Students browse every course and enroll themselves while the course is open
-- (attendance enabled). Enrollment is approved immediately.
create or replace function public.available_courses() returns table(
 id uuid, code text, name text, department_id uuid, academic_level_id uuid, term_id uuid,
 attendance_enabled boolean, enrolled boolean
) language sql stable security definer set search_path = '' as $$
 select c.id, c.code, c.name, c.department_id, c.academic_level_id, c.term_id,
  coalesce(c.attendance_enabled, true),
  exists(select 1 from public.course_enrollments e where e.course_id=c.id and e.student_id=auth.uid() and e.approved)
 from public.courses c
 where exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='student' and p.is_active)
 order by c.code;
$$;
revoke all on function public.available_courses() from public,anon;
grant execute on function public.available_courses() to authenticated;

create or replace function public.self_enroll(p_course uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare is_open boolean;
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and role='student' and is_active) then
  raise exception 'FORBIDDEN';
 end if;
 select coalesce(attendance_enabled, true) into is_open from public.courses where id=p_course;
 if not found then raise exception 'INVALID_INPUT'; end if;
 if not is_open then raise exception 'ENROLLMENT_CLOSED'; end if;
 insert into public.course_enrollments(student_id,course_id,approved) values(auth.uid(),p_course,true)
 on conflict(student_id,course_id) do update set approved=true;
 insert into public.audit_logs(actor_id,action,resource,resource_id,details)
 values(auth.uid(),'STUDENT_SELF_ENROLLED','course_enrollments',auth.uid()::text||':'||p_course::text,jsonb_build_object('course_id',p_course));
end $$;
revoke all on function public.self_enroll(uuid) from public,anon;
grant execute on function public.self_enroll(uuid) to authenticated;
