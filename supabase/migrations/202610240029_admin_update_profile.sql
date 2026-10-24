-- Super admins edit a person's profile (name, mobile, university ID, department, level).
-- profiles has no client UPDATE policy, so direct updates changed nothing while reporting success.
-- This function is the one write path: only keys present in p_changes are changed, failures raise
-- (duplicate university ID, invalid mobile), and every edit is audited with the old values.
create or replace function public.admin_update_profile(p_user uuid, p_changes jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare old public.profiles;
begin
 if public.current_role() is distinct from 'super_admin' then raise exception 'FORBIDDEN'; end if;
 select * into old from public.profiles where id = p_user for update;
 if not found then raise exception 'INVALID_INPUT'; end if;
 if p_changes ? 'full_name' and length(btrim(p_changes->>'full_name')) not between 2 and 120 then raise exception 'INVALID_INPUT'; end if;
 update public.profiles set
  full_name = case when p_changes ? 'full_name' then btrim(p_changes->>'full_name') else full_name end,
  university_id = case when p_changes ? 'university_id' then nullif(btrim(p_changes->>'university_id'), '') else university_id end,
  phone = case when p_changes ? 'phone' then nullif(btrim(p_changes->>'phone'), '') else phone end,
  department_id = case when p_changes ? 'department_id' then nullif(p_changes->>'department_id', '')::uuid else department_id end,
  academic_level_id = case when p_changes ? 'academic_level_id' then nullif(p_changes->>'academic_level_id', '')::uuid else academic_level_id end
 where id = p_user;
 insert into public.audit_logs(actor_id, action, resource, resource_id, details)
 values(auth.uid(), 'PROFILE_UPDATED', 'profiles', p_user::text,
  jsonb_build_object('old', jsonb_build_object('full_name', old.full_name, 'university_id', old.university_id, 'phone', old.phone,
   'department_id', old.department_id, 'academic_level_id', old.academic_level_id), 'changes', p_changes));
exception
 when unique_violation then raise exception 'UNIVERSITY_ID_TAKEN';
 when check_violation or invalid_text_representation or foreign_key_violation then raise exception 'INVALID_INPUT';
end $$;
revoke all on function public.admin_update_profile(uuid, jsonb) from public, anon;
grant execute on function public.admin_update_profile(uuid, jsonb) to authenticated;
