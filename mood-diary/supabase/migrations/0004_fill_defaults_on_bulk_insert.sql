-- supabase-js при вставке массива объектов подставляет NULL в поля, которых нет в части объектов,
-- вместо значений по умолчанию. Подставляем значения по умолчанию сами.
create or replace function public.metrics_fill_defaults() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.emoji     := coalesce(new.emoji, '');
  new.kind      := coalesce(new.kind, 'scale');
  new.min_value := coalesce(new.min_value, 1);
  new.max_value := coalesce(new.max_value, 10);
  new.step      := coalesce(new.step, 1);
  new.min_label := coalesce(new.min_label, '');
  new.max_label := coalesce(new.max_label, '');
  new.unit      := coalesce(new.unit, '');
  new.polarity  := coalesce(new.polarity, 'high');
  new.role      := coalesce(new.role, '');
  new.context   := coalesce(new.context, 'daily');
  new.sort      := coalesce(new.sort, 0);
  new.archived  := coalesce(new.archived, false);
  return new;
end $$;

create or replace function public.tags_fill_defaults() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.emoji := coalesce(new.emoji, '');
  new.sort  := coalesce(new.sort, 0);
  return new;
end $$;

drop trigger if exists metrics_fill_defaults on public.metrics;
create trigger metrics_fill_defaults before insert on public.metrics
  for each row execute function public.metrics_fill_defaults();
drop trigger if exists tags_fill_defaults on public.tags;
create trigger tags_fill_defaults before insert on public.tags
  for each row execute function public.tags_fill_defaults();
