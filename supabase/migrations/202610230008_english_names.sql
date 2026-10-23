-- Optional English names so departments, levels and terms follow the viewer's language.
alter table public.departments add column if not exists name_en text;
alter table public.academic_levels add column if not exists name_en text;
alter table public.academic_terms add column if not exists name_en text;
