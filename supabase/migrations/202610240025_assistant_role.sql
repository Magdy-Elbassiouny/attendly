-- Teaching assistants (المعيدون): a staff role of its own, separate from lecturers (doctor).
-- Added alone because a new enum value must be committed before functions can use it.
alter type public.app_role add value if not exists 'assistant';
