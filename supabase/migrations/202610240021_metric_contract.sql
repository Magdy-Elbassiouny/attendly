-- Metric contract fixes (see docs/metrics.md):
--  * day/week/month buckets and report date filters use the university timezone, not UTC, so a
--    lecture at 01:00 Cairo time counts on its own day;
--  * the low-attendance list uses system_settings.low_attendance_threshold instead of a fixed 75%.
-- Definitions are otherwise unchanged: Present and Late attend, Excused is left out of the rate,
-- absences are the rows written when a lecture (or a weekly lecture's last slot) closes.

create or replace function public.dashboard_stats() returns jsonb language sql stable security invoker set search_path = '' as $$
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
 select to_char(date_trunc('week',scheduled_at at time zone (select timezone from public.system_settings where id)),'YYYY-MM-DD') as name,
 count(*) filter(where status in ('present','late')) as attended,count(*) filter(where status='absent') as absent
 from eligible group by date_trunc('week',scheduled_at at time zone (select timezone from public.system_settings where id)) order by date_trunc('week',scheduled_at at time zone (select timezone from public.system_settings where id)) desc limit 8
), comparison as (
 select c.name,count(e.id) filter(where e.status in ('present','late')) as attended,
 count(e.id) filter(where e.status='absent') as absent from public.courses c left join eligible e on e.course_id=c.id group by c.id order by c.name limit 30
), low as (
 select p.full_name as name,round(100.0*count(*) filter(where e.status in ('present','late'))/nullif(count(*) filter(where e.status<>'excused'),0)) as percentage
 from eligible e join public.profiles p on p.id=e.student_id group by p.id
 having 100.0*count(*) filter(where e.status in ('present','late'))/nullif(count(*) filter(where e.status<>'excused'),0)<(select low_attendance_threshold from public.system_settings where id) limit 25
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

create or replace function public.report_summary(p_filters jsonb default '{}') returns jsonb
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
 and (nullif(p_filters->>'from','') is null or s.scheduled_at>=((p_filters->>'from')::date::timestamp at time zone (select timezone from public.system_settings where id)))
 and (nullif(p_filters->>'to','') is null or s.scheduled_at<(((p_filters->>'to')::date+1)::timestamp at time zone (select timezone from public.system_settings where id)))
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

create or replace function public.super_admin_stats(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
 res jsonb;
 tz text;
 cur_role public.app_role;
begin
 cur_role := public.current_role();
 if cur_role not in ('admin', 'super_admin') then raise exception 'FORBIDDEN'; end if;
 select coalesce(timezone,'Africa/Cairo') into tz from public.system_settings where id;

 with eligible as (
  select a.*, s.course_id, s.title, s.scheduled_at, c.department_id, c.name as course_name, c.code as course_code
  from public.attendance_records a
  join public.lecture_sessions s on s.id=a.session_id
  join public.courses c on c.id=s.course_id
  where s.state='closed'
 ),
 kpi as (
  select
   (select count(*) from public.profiles where role='doctor') as total_doctors,
   (select count(distinct p.id) from public.profiles p where p.role='doctor' and p.is_active and (
     exists(select 1 from public.doctor_course_assignments a where a.doctor_id=p.id) or
     exists(select 1 from public.lecture_sessions ls where ls.created_by=p.id and ls.scheduled_at >= now() - interval '30 days')
   )) as active_doctors,
   (select count(distinct id) from public.profiles where role='student') as total_students,
   (select count(distinct ce.student_id) from public.course_enrollments ce
    join public.courses c on c.id=ce.course_id
    where ce.approved and c.attendance_enabled) as students_in_active_courses,
   (select count(*) from public.courses) as total_courses,
   (select count(*) from public.courses where attendance_enabled) as courses_attendance_enabled,
   (select count(*) from public.lecture_sessions where state<>'cancelled') as total_lectures,
   (select count(*) from public.lecture_sessions
    where (scheduled_at at time zone (select timezone from public.system_settings))::date=(now() at time zone (select timezone from public.system_settings))::date
    and state<>'cancelled') as today_lectures,
   (select count(*) from public.lecture_sessions where state='active' and not paused and closes_at>clock_timestamp()) as active_qr_sessions,
   (select count(*) from public.attendance_records) as total_attendance_records,
   coalesce((select round(100.0*count(*) filter(where status in ('present','late'))/nullif(count(*) filter(where status<>'excused'),0)) from eligible), 0) as overall_attendance_rate
 ),
 daily as (
  select to_char(date_trunc('day', scheduled_at at time zone tz), 'YYYY-MM-DD') as date,
   count(*) filter(where status='present') as present,
   count(*) filter(where status='late') as late,
   count(*) filter(where status='absent') as absent
  from eligible
  where scheduled_at >= now() - (p_days || ' days')::interval
  group by date_trunc('day', scheduled_at at time zone tz)
  order by date_trunc('day', scheduled_at at time zone tz) asc
 ),
 weekly as (
  select to_char(date_trunc('week', scheduled_at at time zone tz), 'YYYY-MM-DD') as week,
   count(*) as sessions,
   count(*) filter(where status in ('present','late')) as attended
  from eligible
  where scheduled_at >= now() - interval '12 weeks'
  group by date_trunc('week', scheduled_at at time zone tz)
  order by date_trunc('week', scheduled_at at time zone tz) asc
 ),
 monthly as (
  select to_char(date_trunc('month', scheduled_at at time zone tz), 'YYYY-MM') as month,
   round(100.0*count(*) filter(where status in ('present','late'))/nullif(count(*) filter(where status<>'excused'),0)) as rate
  from eligible
  where scheduled_at >= now() - interval '12 months'
  group by date_trunc('month', scheduled_at at time zone tz)
  order by date_trunc('month', scheduled_at at time zone tz) asc
 ),
 status_counts as (
  select
   count(*) filter(where status='present') as present,
   count(*) filter(where status='late') as late,
   count(*) filter(where status='absent') as absent,
   count(*) filter(where status='excused') as excused
  from eligible
  where scheduled_at >= now() - (p_days || ' days')::interval
 ),
 student_reg as (
  select to_char(date_trunc('day', created_at at time zone tz), 'YYYY-MM-DD') as date, count(*) as count
  from public.profiles where role='student' and created_at >= now() - (p_days || ' days')::interval
  group by date_trunc('day', created_at at time zone tz) order by date_trunc('day', created_at at time zone tz) asc
 ),
 doctor_reg as (
  select to_char(date_trunc('day', created_at at time zone tz), 'YYYY-MM-DD') as date, count(*) as count
  from public.profiles where role='doctor' and created_at >= now() - (p_days || ' days')::interval
  group by date_trunc('day', created_at at time zone tz) order by date_trunc('day', created_at at time zone tz) asc
 ),
 active_courses as (
  select c.id, c.name, c.code, count(distinct e.session_id) as sessions, count(e.id) filter(where e.status in ('present','late')) as attended
  from public.courses c
  left join eligible e on e.course_id = c.id
  group by c.id order by attended desc limit 10
 ),
 dept_stats as (
  select d.id, d.name,
   count(e.id) as total_records,
   coalesce(round(100.0*count(e.id) filter(where e.status in ('present','late'))/nullif(count(e.id) filter(where e.status<>'excused'),0)), 0) as attendance_rate
  from public.departments d
  left join eligible e on e.department_id = d.id
  group by d.id order by d.name asc
 )
 select jsonb_build_object(
  'kpi', (select to_jsonb(kpi) from kpi),
  'daily', coalesce((select jsonb_agg(daily) from daily), '[]'::jsonb),
  'weekly', coalesce((select jsonb_agg(weekly) from weekly), '[]'::jsonb),
  'monthly', coalesce((select jsonb_agg(monthly) from monthly), '[]'::jsonb),
  'status_distribution', (select to_jsonb(status_counts) from status_counts),
  'student_registrations', coalesce((select jsonb_agg(student_reg) from student_reg), '[]'::jsonb),
  'doctor_registrations', coalesce((select jsonb_agg(doctor_reg) from doctor_reg), '[]'::jsonb),
  'active_courses', coalesce((select jsonb_agg(active_courses) from active_courses), '[]'::jsonb),
  'department_attendance', coalesce((select jsonb_agg(dept_stats) from dept_stats), '[]'::jsonb)
 ) into res;

 return res;
end $$;
