-- Откат 0005. Признаки сначала копируются в backup, потом удаляются; отметки в записях
-- (tag_ids) остаются, но без тегов ни на что не влияют.
create schema if not exists backup;
create table if not exists backup.tags_signs_0005 as
  select * from public.tags where kind <> 'event';
delete from public.tags where kind <> 'event';
create or replace function public.tags_fill_defaults() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.emoji := coalesce(new.emoji, '');
  new.sort  := coalesce(new.sort, 0);
  return new;
end $$;
alter table public.tags drop constraint if exists tags_kind_check;
alter table public.tags drop column if exists role;
alter table public.tags drop column if exists kind;
