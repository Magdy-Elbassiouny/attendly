-- Students may skip the university ID at sign-up and add it once from their account.
-- After that only a super admin can change it, since attendance records rely on it.
create or replace function public.set_my_university_id(p_university_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare v text := btrim(p_university_id);
begin
 if auth.uid() is null then raise exception 'UNAUTHENTICATED'; end if;
 if length(v) not between 2 and 40 then raise exception 'INVALID_INPUT'; end if;
 update public.profiles set university_id = v where id = auth.uid() and university_id is null;
 if not found then raise exception 'FORBIDDEN'; end if;
exception when unique_violation then raise exception 'UNIVERSITY_ID_TAKEN';
end $$;
revoke all on function public.set_my_university_id(text) from public, anon;
grant execute on function public.set_my_university_id(text) to authenticated;

-- The product is now called AttendX.
alter table public.system_settings alter column brand_name set default 'AttendX';
update public.system_settings set brand_name = 'AttendX' where brand_name = 'Attendly';
