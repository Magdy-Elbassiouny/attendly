-- SECURITY INVOKER is intentional: every aggregate is constrained by caller RLS.
create function public.dashboard_stats() returns jsonb language sql stable security invoker set search_path = '' as $$
with eligible as (
 select a.*,s.course_id,s.title,s.scheduled_at from public.attendance_records a
 join public.lecture_sessions s on s.id=a.session_id where s.state='closed'
), totals as (
 select count(*) filter(where status='present') as present,count(*) filter(where status='late') as late,
 count(*) filter(where status='absent') as absent,count(*) filter(where status='excused') as excused,
 round(100.0*count(*) filter(where status in ('present','late'))/nullif(count(*) filter(where status<>'excused'),0)) as percentage from eligible
), lectures as (
 select s.id,s.title as name,count(a.id) filter(where a.status in ('present','late')) as attended,
 count(a.id) filter(where a.status='absent') as absent
 from public.lecture_sessions s left join eligible a on a.session_id=s.id where s.state='closed'
 group by s.id order by s.scheduled_at desc limit 12
), weekly as (
 select to_char(date_trunc('week',scheduled_at),'YYYY-MM-DD') as name,
 count(*) filter(where status in ('present','late')) as attended,count(*) filter(where status='absent') as absent
 from eligible group by date_trunc('week',scheduled_at) order by date_trunc('week',scheduled_at) desc limit 8
), comparison as (
 select c.name,count(e.id) filter(where e.status in ('present','late')) as attended,
 count(e.id) filter(where e.status='absent') as absent from public.courses c left join eligible e on e.course_id=c.id group by c.id order by c.name limit 30
), low as (
 select p.full_name as name,round(100.0*count(*) filter(where e.status in ('present','late'))/nullif(count(*) filter(where e.status<>'excused'),0)) as percentage
 from eligible e join public.profiles p on p.id=e.student_id group by p.id
 having 100.0*count(*) filter(where e.status in ('present','late'))/nullif(count(*) filter(where e.status<>'excused'),0)<75 limit 25
)
select jsonb_build_object(
 'courses',(select count(*) from public.courses),
 'students',(select count(distinct student_id) from public.course_enrollments where approved),
 'lectures',(select count(*) from public.lecture_sessions where state<>'cancelled'),
 'today',(select count(*) from public.lecture_sessions where (scheduled_at at time zone (select timezone from public.system_settings))::date=(now() at time zone (select timezone from public.system_settings))::date and state<>'cancelled'),
 'active',(select count(*) from public.lecture_sessions where state='active' and not paused and closes_at>now()),
 'totals',(select to_jsonb(totals) from totals),
 'trend',coalesce((select jsonb_agg(lectures) from lectures),'[]'::jsonb),
 'weekly',coalesce((select jsonb_agg(weekly) from weekly),'[]'::jsonb),
 'comparison',coalesce((select jsonb_agg(comparison) from comparison),'[]'::jsonb),
 'low',coalesce((select jsonb_agg(low) from low),'[]'::jsonb)
)
$$;
revoke all on function public.dashboard_stats() from public,anon;
grant execute on function public.dashboard_stats() to authenticated;

create function public.close_expired_sessions() returns integer language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions; n integer:=0;
begin
 for s in select * from public.lecture_sessions where state='active' and closes_at<=clock_timestamp() for update skip locked loop
  update public.lecture_sessions set state='closed',closed_at=clock_timestamp(),qr_version=qr_version+1 where id=s.id;
  insert into public.attendance_records(student_id,session_id,status,method)
  select student_id,s.id,'absent','system' from public.session_roster where session_id=s.id on conflict(student_id,session_id) do nothing;
  n:=n+1;
 end loop;
 delete from public.rate_limits where window_start < now()-interval '1 day';
 return n;
end $$;
revoke all on function public.close_expired_sessions() from public,anon,authenticated;
grant execute on function public.close_expired_sessions() to service_role;

create function public.import_enrollments(p_rows jsonb) returns integer language plpgsql security definer set search_path = '' as $$
declare item jsonb; n integer:=0;
begin
 if public.current_role() is distinct from 'admin'::public.app_role then raise exception 'FORBIDDEN'; end if;
 if jsonb_array_length(p_rows)>500 then raise exception 'INVALID_INPUT'; end if;
 for item in select * from jsonb_array_elements(p_rows) loop
  insert into public.course_enrollments(student_id,course_id,approved) values((item->>'student_id')::uuid,(item->>'course_id')::uuid,true)
  on conflict(student_id,course_id) do update set approved=true;
  n:=n+1;
 end loop;
 return n;
end $$;
revoke all on function public.import_enrollments(jsonb) from public,anon;
grant execute on function public.import_enrollments(jsonb) to authenticated;
