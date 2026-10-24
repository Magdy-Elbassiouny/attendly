-- Super admins can delete any lecture (scheduled, running, closed or cancelled), together with
-- its roster and every attendance record. Audited. For a weekly lecture the remaining slots are
-- re-finalized, so students whose absence sat on the deleted slot are counted once again.
create or replace function public.delete_session(p_session uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions; removed integer;
begin
 if public.current_role() not in ('admin','super_admin') then raise exception 'FORBIDDEN'; end if;
 select * into s from public.lecture_sessions where id=p_session for update;
 if not found then raise exception 'INVALID_INPUT'; end if;
 delete from public.attendance_adjustments where attendance_id in
  (select id from public.attendance_records where session_id=p_session);
 delete from public.attendance_records where session_id=p_session;
 get diagnostics removed = row_count;
 delete from public.lecture_sessions where id=p_session;
 perform public.finalize_lecture_group(s.lecture_group);
 insert into public.audit_logs(actor_id,action,resource,resource_id,details)
 values(auth.uid(),'SESSION_DELETED','lecture_sessions',p_session::text,
  jsonb_build_object('title',s.title,'course_id',s.course_id,'scheduled_at',s.scheduled_at,'state',s.state,'records_removed',removed));
end $$;
revoke all on function public.delete_session(uuid) from public,anon;
grant execute on function public.delete_session(uuid) to authenticated;
