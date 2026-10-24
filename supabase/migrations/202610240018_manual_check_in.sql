-- Lecturers can record a student's attendance by hand (no internet, phone or account problems)
-- while a lecture is running or after it closes. Each one is logged with the lecturer's reason.
alter table public.attendance_records drop constraint if exists attendance_records_method_check;
alter table public.attendance_records add constraint attendance_records_method_check
 check (method in ('qr','system','adjustment','manual'));

create or replace function public.manual_check_in(p_session uuid, p_student uuid, p_status public.attendance_status, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions; existing public.attendance_records; reason text := btrim(coalesce(p_reason,''));
begin
 select * into s from public.lecture_sessions where id=p_session for update;
 if not found or not public.manages_course(s.course_id) then raise exception 'FORBIDDEN'; end if;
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
revoke all on function public.manual_check_in(uuid,uuid,public.attendance_status,text) from public,anon;
grant execute on function public.manual_check_in(uuid,uuid,public.attendance_status,text) to authenticated;
