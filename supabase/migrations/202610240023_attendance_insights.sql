-- Attendance insights: deterministic, explainable indicators computed from real records only.
-- SECURITY INVOKER: every row passes the caller's RLS, so lecturers see only their courses,
-- students only themselves, and the security-event review signals only reach admins.
--  * breach      : >= 3 eligible lectures and attendance below the threshold (a fact).
--  * at_risk     : >= 3 eligible lectures and within 10 points above the threshold, or absent
--                  from 2 of the last 3 (a rule-based prompt to check in, not a prediction).
--  * best_possible: the rate if the student attends every remaining scheduled lecture; below the
--                  threshold means the minimum can no longer be reached this term (arithmetic).
-- Nothing here changes any record or triggers any action.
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
), spikes as (
 -- Review signals: lectures where 80%+ of QR check-ins landed in a single minute.
 select x.session_id, s.title, c.code, s.scheduled_at, x.qr, x.peak
 from (
  select session_id, sum(n) as qr, max(n) as peak from (
   select a.session_id, date_trunc('minute', a.recorded_at) m, count(*) n
   from public.attendance_records a
   where a.method='qr' and a.recorded_at >= now() - interval '30 days'
   group by 1, 2
  ) per_minute group by session_id
 ) x
 join public.lecture_sessions s on s.id=x.session_id join public.courses c on c.id=s.course_id
 where (p_course is null or s.course_id=p_course) and x.qr >= 10 and x.peak >= 0.8 * x.qr
 order by s.scheduled_at desc limit 10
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
   select r.*, p.full_name, p.university_id from rejected r join public.profiles p on p.id=r.student_id) r), '[]'::jsonb),
 'spikes', coalesce((select jsonb_agg(row_to_json(s)) from spikes s), '[]'::jsonb)
)
$$;
revoke all on function public.attendance_insights(uuid) from public,anon;
grant execute on function public.attendance_insights(uuid) to authenticated;

-- Optional AI-written summaries, cached per scope, day and input so the same numbers are only
-- summarised once (cost control). Only de-identified aggregates are ever sent to the provider.
create table if not exists public.ai_insight_snapshots (
 id bigint generated always as identity primary key,
 scope text not null check (scope in ('platform','doctor')),
 owner_id uuid references public.profiles(id) on delete cascade,
 day date not null,
 input_hash text not null,
 locale text not null check (locale in ('en','ar')),
 summary text not null,
 model text not null,
 created_at timestamptz not null default now(),
 unique (scope, owner_id, day, input_hash, locale)
);
alter table public.ai_insight_snapshots enable row level security;
drop policy if exists ai_snapshots_read on public.ai_insight_snapshots;
create policy ai_snapshots_read on public.ai_insight_snapshots for select to authenticated
 using (owner_id = auth.uid() or public.current_role() in ('admin','super_admin'));
grant select on public.ai_insight_snapshots to authenticated;
grant insert on public.ai_insight_snapshots to service_role;
