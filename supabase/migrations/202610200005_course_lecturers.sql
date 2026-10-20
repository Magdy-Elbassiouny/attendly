-- Expose only lecturer display names for authorized course members.
create function public.course_lecturers(p_course uuid) returns table(full_name text)
language sql stable security definer set search_path = '' as $$
 select p.full_name from public.profiles p
 join public.doctor_course_assignments a on a.doctor_id=p.id
 where a.course_id=p_course and public.can_read_course(p_course)
 order by p.full_name
$$;
revoke all on function public.course_lecturers(uuid) from public,anon;
grant execute on function public.course_lecturers(uuid) to authenticated;
