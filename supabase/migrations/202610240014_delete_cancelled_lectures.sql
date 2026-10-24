-- Super admins can permanently delete a cancelled lecture (and anything recorded for it).
-- Only cancelled lectures qualify, so closed lectures keep their attendance history.
create or replace function public.delete_cancelled_session(p_session uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions;
begin
 if public.current_role() not in ('admin','super_admin') then raise exception 'FORBIDDEN'; end if;
 select * into s from public.lecture_sessions where id=p_session for update;
 if not found or s.state<>'cancelled' then raise exception 'INVALID_TRANSITION'; end if;
 delete from public.attendance_adjustments where attendance_id in
  (select id from public.attendance_records where session_id=p_session);
 delete from public.attendance_records where session_id=p_session;
 delete from public.lecture_sessions where id=p_session;
 insert into public.audit_logs(actor_id,action,resource,resource_id,details)
 values(auth.uid(),'SESSION_DELETED','lecture_sessions',p_session::text,
  jsonb_build_object('title',s.title,'course_id',s.course_id,'scheduled_at',s.scheduled_at));
end $$;
revoke all on function public.delete_cancelled_session(uuid) from public,anon;
grant execute on function public.delete_cancelled_session(uuid) to authenticated;
