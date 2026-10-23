-- Mobile numbers: required for students at sign-up and for doctors created by a super admin.
-- Doctors no longer need a university ID, so it becomes optional (students still provide one).
alter table public.profiles add column if not exists phone text;
alter table public.profiles drop constraint if exists valid_phone;
alter table public.profiles add constraint valid_phone check (phone is null or phone ~ '^\+?[0-9]{8,15}$');
alter table public.profiles alter column university_id drop not null;

create or replace function public.handle_signup() returns trigger language plpgsql security definer set search_path = '' as $$
declare reg_enabled boolean;
begin
 select registration_enabled into reg_enabled from public.system_settings where id = true;
 if reg_enabled is false then raise exception 'REGISTRATION_DISABLED'; end if;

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
