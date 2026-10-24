-- Staff accounts while student registration is closed. Supabase Auth writes app_metadata after
-- inserting the user, so the signup trigger can't see it. Instead the trusted server (service role)
-- records a short-lived grant for the exact email just before creating a lecturer or assistant
-- account; the trigger consumes it. Users have no access to this table.
create table if not exists public.staff_signup_grants (
 email text primary key,
 expires_at timestamptz not null default now() + interval '5 minutes'
);
alter table public.staff_signup_grants enable row level security;
revoke all on public.staff_signup_grants from public, anon, authenticated;
grant select, insert, update, delete on public.staff_signup_grants to service_role;

create or replace function public.handle_signup() returns trigger language plpgsql security definer set search_path = '' as $$
declare reg_enabled boolean; granted boolean;
begin
 delete from public.staff_signup_grants where email = lower(new.email) and expires_at > now() returning true into granted;
 select registration_enabled into reg_enabled from public.system_settings where id = true;
 if reg_enabled is false and granted is not true then
  raise exception 'REGISTRATION_DISABLED';
 end if;

 if not exists(
  select 1 from public.system_settings
  where lower(split_part(new.email,'@',2))=any(allowed_email_domains)
 ) then raise exception 'INVALID_INPUT'; end if;

 insert into public.profiles(id,full_name,email,university_id,phone,department_id,academic_level_id,role,is_active)
 values(new.id,new.raw_user_meta_data->>'full_name',new.email,nullif(new.raw_user_meta_data->>'university_id',''),
 nullif(new.raw_user_meta_data->>'phone',''),
 (new.raw_user_meta_data->>'department_id')::uuid,(new.raw_user_meta_data->>'academic_level_id')::uuid,'student',true);
 insert into public.student_profiles(id) values(new.id);
 return new;
end $$;
