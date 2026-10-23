-- A course can be open to every level (null level): students from any level may be enrolled.
alter table public.courses alter column academic_level_id drop not null;
