-- «Тревожные звоночки»: теги делятся на события и признаки спада / подъёма.
-- kind: 'event' — «Что было сегодня», 'down' — признак спада, 'up' — признак подъёма.
-- role: 'crisis' — признак, который сразу считается кризисным (как пункт «Мысли навредить себе»).
alter table public.tags add column if not exists kind text not null default 'event';
alter table public.tags add column if not exists role text not null default '';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tags_kind_check') then
    alter table public.tags add constraint tags_kind_check check (kind in ('event', 'down', 'up'));
  end if;
end $$;

-- массовая вставка из supabase-js может прислать NULL вместо значения по умолчанию
create or replace function public.tags_fill_defaults() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.emoji := coalesce(new.emoji, '');
  new.sort  := coalesce(new.sort, 0);
  new.kind  := coalesce(new.kind, 'event');
  new.role  := coalesce(new.role, '');
  return new;
end $$;

-- признаки по умолчанию для уже существующих владельцев дневника (у кого признаков ещё нет)
insert into public.tags (user_id, name, emoji, kind, role, sort)
select u.id, s.name, s.emoji, s.kind, s.role, s.sort
from public.users u
cross join (values
  ('Плаксивость',           '😢', 'down', '',       0),
  ('Ничего не радует',      '🫥', 'down', '',       1),
  ('Апатия',                '😶', 'down', '',       2),
  ('Нет сил встать',        '🛌', 'down', '',       3),
  ('Не хочу никого видеть', '🚪', 'down', '',       4),
  ('Чувство вины',          '🌧', 'down', '',       5),
  ('Нет аппетита',          '🍽', 'down', '',       6),
  ('Заедаю',                '🍫', 'down', '',       7),
  ('Не хочется существовать','🕳', 'down', 'crisis', 8),
  ('Не хочется спать',      '🌙', 'up',   '',       0),
  ('Много трачу',           '💸', 'up',   '',       1),
  ('Куча планов',           '🚀', 'up',   '',       2),
  ('Говорю без остановки',  '🗣', 'up',   '',       3),
  ('Рискую',                '🎢', 'up',   '',       4)
) as s(name, emoji, kind, role, sort)
where u.role = 'owner'
  and not exists (select 1 from public.tags t where t.user_id = u.id and t.kind <> 'event');
