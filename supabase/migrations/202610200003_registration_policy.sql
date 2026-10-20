alter table public.system_settings add column allowed_email_domains text[] not null default '{}';
alter table public.profiles add constraint valid_university_id check(length(university_id) between 2 and 40);

-- Enforce email-domain policy in the database Auth trigger too, so direct Auth
-- signups cannot bypass the application's registration endpoint.
create or replace function public.handle_signup() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if not exists(
  select 1 from public.system_settings
  where lower(split_part(new.email,'@',2))=any(allowed_email_domains)
 ) then raise exception 'INVALID_INPUT'; end if;
 insert into public.profiles(id,full_name,email,university_id,department_id,academic_level_id)
 values(new.id,new.raw_user_meta_data->>'full_name',new.email,new.raw_user_meta_data->>'university_id',
 (new.raw_user_meta_data->>'department_id')::uuid,(new.raw_user_meta_data->>'academic_level_id')::uuid);
 insert into public.student_profiles(id) values(new.id);
 return new;
end $$;
