-- Check-in at scale (100+ students scanning the same code):
--  * check_in takes a shared lock on the lecture, so concurrent check-ins run in parallel instead
--    of one after another; a lecture can't be closed or paused mid check-in.
--  * attendance_insights drops the "check-ins within one minute" signal: in a full lecture hall
--    almost everyone scans in the same minute, so it flagged normal lectures.
create or replace function public.check_in(p_student uuid,p_session uuid,p_version integer,p_expires timestamptz,p_preview boolean default false,p_device text default null,p_device_label text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions; a public.attendance_records; st public.attendance_status; active_status boolean; course_enabled boolean; bound text;
begin
 -- FOR SHARE: many students check in at once (no queue); closing or pausing (FOR UPDATE)
 -- still waits for check-ins in flight. Duplicates are prevented by unique(student_id, session_id).
 select * into s from public.lecture_sessions where id=p_session for share;
 if not found or s.state<>'active' or s.paused or s.closes_at<=clock_timestamp() then raise exception 'SESSION_CLOSED'; end if;
 if p_expires<=clock_timestamp() or s.qr_version<>p_version then raise exception 'INVALID_QR'; end if;

 select is_active into active_status from public.profiles where id=p_student and role='student';
 if active_status is not true or not exists(select 1 from auth.users where id=p_student and email_confirmed_at is not null) then
  raise exception 'FORBIDDEN';
 end if;

 select attendance_enabled into course_enabled from public.courses where id=s.course_id;
 if not coalesce(course_enabled, true) then
  raise exception 'COURSE_ATTENDANCE_DISABLED';
 end if;

 if not exists(select 1 from public.session_roster where session_id=s.id and student_id=p_student)
 or not exists(select 1 from public.course_enrollments where course_id=s.course_id and student_id=p_student and approved) then
  raise exception 'NOT_ENROLLED';
 end if;

 -- Device checks run on preview too, so the student learns before confirming.
 if p_device is not null then
  select device_hash into bound from public.student_devices where student_id=p_student;
  if bound is not null and bound<>p_device then raise exception 'DEVICE_MISMATCH'; end if;
  if bound is null and exists(select 1 from public.student_devices where device_hash=p_device) then
   raise exception 'DEVICE_IN_USE';
  end if;
 end if;

 if p_preview then return jsonb_build_object('title',s.title,'course',(select name from public.courses where id=s.course_id),'closes_at',s.closes_at); end if;
 if exists(select 1 from public.attendance_records where student_id=p_student and session_id=s.id) then raise exception 'ALREADY_RECORDED'; end if;
 if s.lecture_group is not null and exists(
  select 1 from public.attendance_records w join public.lecture_sessions o on o.id=w.session_id
  where o.lecture_group=s.lecture_group and w.student_id=p_student
 ) then raise exception 'ALREADY_RECORDED'; end if;

 if p_device is not null then
  insert into public.student_devices(student_id,device_hash,label) values(p_student,p_device,left(p_device_label,80))
  on conflict (student_id) do update set last_seen_at=clock_timestamp(), label=coalesce(excluded.label,public.student_devices.label);
 end if;

 st := case when clock_timestamp()>s.started_at+make_interval(mins=>s.late_after_minutes) then 'late'::public.attendance_status else 'present'::public.attendance_status end;
 insert into public.attendance_records(student_id,session_id,status,method) values(p_student,s.id,st,'qr') returning * into a;
 return to_jsonb(a);
exception when unique_violation then
 if exists(select 1 from public.student_devices where device_hash=p_device and student_id<>p_student) then raise exception 'DEVICE_IN_USE'; end if;
 raise exception 'ALREADY_RECORDED';
end $$;

create or replace function public.attendance_insights(p_course uuid default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
with settings as (
 select coalesce(low_attendance_threshold,75) as threshold, coalesce(timezone,'Africa/Cairo') as tz
 from public.system_settings where id
), eligible as (
 select a.student_id, a.status, s.course_id, s.id as session_id, s.scheduled_at, s.lecture_group
 from public.attendance_records a join public.lecture_sessions s on s.id=a.session_id
 where s.state='closed' and (p_course is null or s.course_id=p_course)
), remaining as (
 select course_id, count(distinct coalesce(lecture_group::text, id::text)) as n
 from public.lecture_sessions where state='scheduled' and scheduled_at > now() and (p_course is null or course_id=p_course)
 group by course_id
), per_student as (
 select e.student_id, e.course_id,
  count(*) filter (where e.status='present') as present,
  count(*) filter (where e.status='late') as late,
  count(*) filter (where e.status='absent') as absent,
  count(*) filter (where e.status='excused') as excused,
  count(*) filter (where e.status<>'excused') as eligible,
  count(*) filter (where e.status in ('present','late')) as attended
 from eligible e group by e.student_id, e.course_id
), recent as (
 select student_id, course_id, count(*) filter (where status='absent') as recent_absent
 from (
  select e.*, row_number() over (partition by e.student_id, e.course_id order by e.scheduled_at desc) rn
  from eligible e where e.status<>'excused'
 ) x where rn <= 3 group by student_id, course_id
), scored as (
 select p.*, coalesce(r.recent_absent,0) as recent_absent, coalesce(m.n,0) as remaining,
  round(100.0*p.attended/nullif(p.eligible,0)) as rate,
  round(100.0*(p.attended+coalesce(m.n,0))/nullif(p.eligible+coalesce(m.n,0),0)) as best_possible,
  (select threshold from settings) as threshold
 from per_student p
 left join recent r on r.student_id=p.student_id and r.course_id=p.course_id
 left join remaining m on m.course_id=p.course_id
), classified as (
 select s.*,
  case
   when s.eligible < 3 then 'insufficient'
   when s.rate < s.threshold then 'breach'
   when s.rate < s.threshold + 10 or s.recent_absent >= 2 then 'at_risk'
   else 'ok'
  end as status
 from scored s
), weekly as (
 select to_char(date_trunc('week', e.scheduled_at at time zone (select tz from settings)),'YYYY-MM-DD') as week,
  count(*) filter (where e.status='present') as present,
  count(*) filter (where e.status='late') as late,
  count(*) filter (where e.status='absent') as absent,
  round(100.0*count(*) filter (where e.status in ('present','late'))/nullif(count(*) filter (where e.status<>'excused'),0)) as rate
 from eligible e
 where e.scheduled_at >= now() - interval '12 weeks'
 group by 1 order by 1
), courses as (
 select c.id, c.code, c.name,
  count(distinct e.session_id) as lectures,
  count(*) filter (where e.status<>'excused') as eligible,
  round(100.0*count(*) filter (where e.status in ('present','late'))/nullif(count(*) filter (where e.status<>'excused'),0)) as rate,
  round(100.0*count(*) filter (where e.status='late')/nullif(count(*) filter (where e.status in ('present','late')),0)) as late_share,
  (select count(*) from classified k where k.course_id=c.id and k.status='breach') as breaches,
  (select count(*) from classified k where k.course_id=c.id and k.status='at_risk') as at_risk
 from public.courses c join eligible e on e.course_id=c.id
 group by c.id order by rate asc nulls last
), lectures as (
 select s.id, s.title, s.scheduled_at, c.code,
  count(*) as roster,
  count(*) filter (where a.status='absent') as absent,
  round(100.0*count(*) filter (where a.status='absent')/nullif(count(*) filter (where a.status<>'excused'),0)) as absence_rate
 from eligible a join public.lecture_sessions s on s.id=a.session_id join public.courses c on c.id=s.course_id
 group by s.id, c.code
 having count(*) >= 5 and 100.0*count(*) filter (where a.status='absent')/nullif(count(*) filter (where a.status<>'excused'),0) >= 40
 order by absence_rate desc, s.scheduled_at desc limit 10
), rejected as (
 -- Review signals: repeated rejected check-ins in the last 7 days (admins only, via RLS).
 select ev.student_id, count(*) as total,
  count(*) filter (where ev.code='INVALID_QR') as invalid_qr,
  count(*) filter (where ev.code in ('DEVICE_MISMATCH','DEVICE_IN_USE')) as device,
  max(ev.created_at) as last_at
 from public.attendance_security_events ev
 where ev.created_at >= now() - interval '7 days' and not ev.preview
 group by ev.student_id
 having count(*) >= 5 or count(*) filter (where ev.code='INVALID_QR') >= 3
 order by count(*) desc limit 25
)
select jsonb_build_object(
 'generated_at', now(),
 'threshold', (select threshold from settings),
 'totals', jsonb_build_object(
   'students', (select count(distinct student_id) from classified),
   'breach', (select count(*) from classified where status='breach'),
   'at_risk', (select count(*) from classified where status='at_risk'),
   'insufficient', (select count(*) from classified where status='insufficient'),
   'cannot_reach', (select count(*) from classified where status in ('breach','at_risk') and best_possible < threshold),
   'rate', (select round(100.0*count(*) filter (where status in ('present','late'))/nullif(count(*) filter (where status<>'excused'),0)) from eligible),
   'eligible', (select count(*) filter (where status<>'excused') from eligible)),
 'students', coalesce((select jsonb_agg(row_to_json(t) order by t.status, t.rate) from (
   select k.student_id, p.full_name, p.university_id, k.course_id, c.code as course_code,
    k.eligible, k.present, k.late, k.absent, k.excused, k.rate, k.recent_absent, k.remaining, k.best_possible, k.status
   from classified k join public.profiles p on p.id=k.student_id join public.courses c on c.id=k.course_id
   where k.status in ('breach','at_risk') limit 300) t), '[]'::jsonb),
 'courses', coalesce((select jsonb_agg(row_to_json(c)) from courses c), '[]'::jsonb),
 'weekly', coalesce((select jsonb_agg(row_to_json(w)) from weekly w), '[]'::jsonb),
 'lectures', coalesce((select jsonb_agg(row_to_json(l)) from lectures l), '[]'::jsonb),
 'rejected', coalesce((select jsonb_agg(row_to_json(r)) from (
   select r.*, p.full_name, p.university_id from rejected r join public.profiles p on p.id=r.student_id) r), '[]'::jsonb)
)
$$;
