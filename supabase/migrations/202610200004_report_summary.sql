create function public.report_summary(p_filters jsonb default '{}') returns jsonb
language sql stable security invoker set search_path = '' as $$
with filtered as (
 select a.*,s.state from public.attendance_records a
 join public.lecture_sessions s on s.id=a.session_id
 join public.courses c on c.id=s.course_id
 where s.state<>'cancelled'
 and (nullif(p_filters->>'course','') is null or c.id=(p_filters->>'course')::uuid)
 and (nullif(p_filters->>'student','') is null or a.student_id=(p_filters->>'student')::uuid)
 and (nullif(p_filters->>'lecture','') is null or s.id=(p_filters->>'lecture')::uuid)
 and (nullif(p_filters->>'department','') is null or c.department_id=(p_filters->>'department')::uuid)
 and (nullif(p_filters->>'status','') is null or a.status::text=p_filters->>'status')
 and (nullif(p_filters->>'from','') is null or s.scheduled_at>=((p_filters->>'from')::date::timestamp at time zone 'UTC'))
 and (nullif(p_filters->>'to','') is null or s.scheduled_at<(((p_filters->>'to')::date+1)::timestamp at time zone 'UTC'))
)
select jsonb_build_object(
 'students',count(distinct student_id),'lectures',count(distinct session_id),
 'present',count(*) filter(where status='present'),
 'late',count(*) filter(where status='late'),
 'absent',count(*) filter(where status='absent'),
 'excused',count(*) filter(where status='excused'),
 'percentage',round(100.0*count(*) filter(where state='closed' and status in ('present','late'))/
 nullif(count(*) filter(where state='closed' and status<>'excused'),0))
) from filtered
$$;
revoke all on function public.report_summary(jsonb) from public,anon;
grant execute on function public.report_summary(jsonb) to authenticated;
