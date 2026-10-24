-- "Registration open" controls students signing themselves up. It must not block the accounts a
-- super admin creates (lecturers, teaching assistants): those are created by the trusted server
-- with app_metadata.admin_created = true. App metadata can only be set with the service role, so
-- a public sign-up can't claim it. The email-domain rule still applies to every account.
create or replace function public.handle_signup() returns trigger language plpgsql security definer set search_path = '' as $$
declare reg_enabled boolean;
begin
 select registration_enabled into reg_enabled from public.system_settings where id = true;
 if reg_enabled is false and coalesce((new.raw_app_meta_data->>'admin_created')::boolean, false) is not true then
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
