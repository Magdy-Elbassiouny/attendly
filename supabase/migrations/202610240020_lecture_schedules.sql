-- Scheduling: rooms and descriptions on lectures, and weekly recurring schedules (lecture_series)
-- that generate one lecture per matching day. Dates and times are interpreted in the university
-- timezone (system_settings.timezone) and stored as UTC timestamps, so daylight-saving changes
-- keep the local start time. A unique (series_id, occurrence_date) prevents duplicates.
alter table public.lecture_sessions add column if not exists room text check (room is null or length(room) <= 80);
alter table public.lecture_sessions add column if not exists description text check (description is null or length(description) <= 1000);

create table if not exists public.lecture_series (
 id uuid primary key default gen_random_uuid(),
 course_id uuid not null references public.courses(id) on delete cascade,
 title text not null check (length(title) between 1 and 160),
 weekdays smallint[] not null check (array_length(weekdays,1) between 1 and 7 and weekdays <@ array[0,1,2,3,4,5,6]::smallint[]),
 start_time time not null,
 duration_minutes integer not null check (duration_minutes between 1 and 480),
 late_after_minutes integer not null check (late_after_minutes between 0 and 480),
 room text check (room is null or length(room) <= 80),
 description text check (description is null or length(description) <= 1000),
 starts_on date not null,
 ends_on date not null,
 timezone text not null,
 created_by uuid not null references public.profiles(id),
 created_at timestamptz not null default now(),
 check (ends_on >= starts_on and ends_on <= starts_on + 210),
 check (late_after_minutes <= duration_minutes)
);
alter table public.lecture_sessions add column if not exists series_id uuid references public.lecture_series(id) on delete set null;
alter table public.lecture_sessions add column if not exists occurrence_date date;
create unique index if not exists lecture_sessions_series_occurrence_key on public.lecture_sessions(series_id, occurrence_date) where series_id is not null;
create index if not exists lecture_sessions_scheduled_idx on public.lecture_sessions(scheduled_at);

alter table public.lecture_series enable row level security;
drop policy if exists lecture_series_read on public.lecture_series;
create policy lecture_series_read on public.lecture_series for select to authenticated using (public.can_read_course(course_id));
grant select on public.lecture_series to authenticated;

-- Local date + local time in the university timezone -> UTC instant.
create or replace function public.local_to_utc(p_day date, p_time time, p_tz text) returns timestamptz
language sql immutable set search_path = '' as $$ select (p_day + p_time) at time zone p_tz $$;

create or replace function public.create_lecture_series(
 p_course uuid, p_title text, p_weekdays smallint[], p_start time, p_duration integer, p_late integer,
 p_room text, p_description text, p_starts date, p_ends date
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare sid uuid; tz text; d date; n integer := 0;
begin
 if not public.manages_course(p_course) then raise exception 'FORBIDDEN'; end if;
 select timezone into tz from public.system_settings where id;
 insert into public.lecture_series(course_id,title,weekdays,start_time,duration_minutes,late_after_minutes,room,description,starts_on,ends_on,timezone,created_by)
 values(p_course,btrim(p_title),p_weekdays,p_start,p_duration,p_late,nullif(btrim(p_room),''),nullif(btrim(p_description),''),p_starts,p_ends,coalesce(tz,'Africa/Cairo'),auth.uid())
 returning id into sid;
 d := p_starts;
 while d <= p_ends loop
  if extract(dow from d)::smallint = any(p_weekdays) then
   insert into public.lecture_sessions(course_id,title,scheduled_at,duration_minutes,late_after_minutes,created_by,room,description,series_id,occurrence_date)
   values(p_course,btrim(p_title),public.local_to_utc(d,p_start,coalesce(tz,'Africa/Cairo')),p_duration,p_late,auth.uid(),
          nullif(btrim(p_room),''),nullif(btrim(p_description),''),sid,d)
   on conflict (series_id, occurrence_date) where series_id is not null do nothing;
   n := n + 1;
  end if;
  d := d + 1;
 end loop;
 if n = 0 then raise exception 'INVALID_INPUT'; end if;
 insert into public.audit_logs(actor_id,action,resource,resource_id,details)
 values(auth.uid(),'SERIES_CREATED','lecture_series',sid::text,jsonb_build_object('course_id',p_course,'lectures',n));
 return sid;
exception when check_violation or invalid_text_representation then raise exception 'INVALID_INPUT';
end $$;

-- Edit one scheduled lecture (title, time, duration, late window, room, description).
create or replace function public.update_lecture(
 p_session uuid, p_title text, p_scheduled timestamptz, p_duration integer, p_late integer, p_room text, p_description text
) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.lecture_sessions;
begin
 select * into s from public.lecture_sessions where id=p_session for update;
 if not found or not public.manages_course(s.course_id) then raise exception 'FORBIDDEN'; end if;
 if s.state <> 'scheduled' then raise exception 'INVALID_TRANSITION'; end if;
 update public.lecture_sessions set title=btrim(p_title), scheduled_at=p_scheduled, duration_minutes=p_duration,
  late_after_minutes=p_late, room=nullif(btrim(p_room),''), description=nullif(btrim(p_description),'')
 where id=s.id;
 insert into public.audit_logs(actor_id,action,resource,resource_id,details)
 values(auth.uid(),'LECTURE_UPDATED','lecture_sessions',s.id::text,jsonb_build_object('scheduled_at',p_scheduled,'previous',s.scheduled_at));
exception when check_violation then raise exception 'INVALID_INPUT';
end $$;

-- Edit this and all following scheduled lectures of a series (started/closed ones are untouched).
create or replace function public.update_series_from(
 p_series uuid, p_from date, p_title text, p_start time, p_duration integer, p_late integer, p_room text, p_description text
) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.lecture_series; n integer;
begin
 select * into r from public.lecture_series where id=p_series for update;
 if not found or not public.manages_course(r.course_id) then raise exception 'FORBIDDEN'; end if;
 update public.lecture_sessions set title=btrim(p_title),
  scheduled_at=public.local_to_utc(occurrence_date,p_start,r.timezone),
  duration_minutes=p_duration, late_after_minutes=p_late,
  room=nullif(btrim(p_room),''), description=nullif(btrim(p_description),'')
 where series_id=r.id and occurrence_date >= p_from and state='scheduled';
 get diagnostics n = row_count;
 if p_from <= r.starts_on then
  update public.lecture_series set title=btrim(p_title), start_time=p_start, duration_minutes=p_duration, late_after_minutes=p_late,
   room=nullif(btrim(p_room),''), description=nullif(btrim(p_description),'') where id=r.id;
 end if;
 insert into public.audit_logs(actor_id,action,resource,resource_id,details)
 values(auth.uid(),'SERIES_UPDATED','lecture_series',r.id::text,jsonb_build_object('from',p_from,'lectures',n));
 return n;
exception when check_violation then raise exception 'INVALID_INPUT';
end $$;

-- Cancel this and all following scheduled lectures of a series, and end the series there.
create or replace function public.cancel_series_from(p_series uuid, p_from date) returns integer
language plpgsql security definer set search_path = '' as $$
declare r public.lecture_series; n integer;
begin
 select * into r from public.lecture_series where id=p_series for update;
 if not found or not public.manages_course(r.course_id) then raise exception 'FORBIDDEN'; end if;
 update public.lecture_sessions set state='cancelled', qr_version=qr_version+1
 where series_id=r.id and occurrence_date >= p_from and state='scheduled';
 get diagnostics n = row_count;
 update public.lecture_series set ends_on=greatest(starts_on, p_from - 1) where id=r.id;
 insert into public.audit_logs(actor_id,action,resource,resource_id,details)
 values(auth.uid(),'SERIES_CANCELLED','lecture_series',r.id::text,jsonb_build_object('from',p_from,'lectures',n));
 return n;
end $$;

revoke all on function public.create_lecture_series(uuid,text,smallint[],time,integer,integer,text,text,date,date) from public,anon;
revoke all on function public.update_lecture(uuid,text,timestamptz,integer,integer,text,text) from public,anon;
revoke all on function public.update_series_from(uuid,date,text,time,integer,integer,text,text) from public,anon;
revoke all on function public.cancel_series_from(uuid,date) from public,anon;
grant execute on function public.create_lecture_series(uuid,text,smallint[],time,integer,integer,text,text,date,date) to authenticated;
grant execute on function public.update_lecture(uuid,text,timestamptz,integer,integer,text,text) to authenticated;
grant execute on function public.update_series_from(uuid,date,text,time,integer,integer,text,text) to authenticated;
grant execute on function public.cancel_series_from(uuid,date) to authenticated;

-- Weekly group lectures can carry a room and description too (new optional parameters).
drop function if exists public.create_lecture_week(uuid,integer,text[],timestamptz[],integer,integer);
create or replace function public.create_lecture_week(p_course uuid,p_week integer,p_titles text[],p_slots timestamptz[],p_duration integer,p_late integer,p_room text default null,p_description text default null) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare g uuid := gen_random_uuid(); ids uuid[] := '{}'; new_id uuid; i integer;
begin
 if not public.manages_course(p_course) then raise exception 'FORBIDDEN'; end if;
 if p_week is null or p_week not between 1 and 60 then raise exception 'INVALID_INPUT'; end if;
 if coalesce(array_length(p_slots,1),0) not between 1 and 12 or array_length(p_titles,1) is distinct from array_length(p_slots,1) then
  raise exception 'INVALID_INPUT';
 end if;
 for i in 1..array_length(p_slots,1) loop
  insert into public.lecture_sessions(course_id,title,scheduled_at,duration_minutes,late_after_minutes,created_by,week_number,lecture_group,slot_number,room,description)
  values(p_course,p_titles[i],p_slots[i],p_duration,p_late,auth.uid(),p_week,g,i,nullif(btrim(p_room),''),nullif(btrim(p_description),'')) returning id into new_id;
  ids := ids || new_id;
 end loop;
 return ids;
exception when check_violation then raise exception 'INVALID_INPUT';
end $$;
revoke all on function public.create_lecture_week(uuid,integer,text[],timestamptz[],integer,integer,text,text) from public,anon;
grant execute on function public.create_lecture_week(uuid,integer,text[],timestamptz[],integer,integer,text,text) to authenticated;
