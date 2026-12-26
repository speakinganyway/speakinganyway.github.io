-- «Банка вкусняшек»: хотелки по категориям.
-- priority: 1 — очень хочу (красный), 2 — хочу (жёлтый), 3 — когда-нибудь (зелёный).
-- done_at — когда хотелка исполнилась; deleted_at — корзина на 30 дней, как у остальных таблиц.
-- Категории по умолчанию создаёт api при первом открытии вкладки.
create table if not exists public.wish_categories (
  id         uuid primary key default gen_random_uuid(),
  user_id    bigint not null references public.users(id) on delete cascade,
  name       text not null,
  emoji      text not null default '',
  sort       int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists wish_categories_user on public.wish_categories(user_id);

create table if not exists public.wishes (
  id          uuid primary key default gen_random_uuid(),
  user_id     bigint not null references public.users(id) on delete cascade,
  category_id uuid not null references public.wish_categories(id) on delete cascade,
  title       text not null,
  price       numeric(12, 2),
  note        text not null default '',
  priority    smallint not null default 2 check (priority between 1 and 3),
  done_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index if not exists wishes_user on public.wishes(user_id);
create index if not exists wishes_category on public.wishes(category_id);

do $$
declare t text;
begin
  foreach t in array array['wish_categories', 'wishes'] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s', t);
    execute format('create trigger touch_%1$s before update on public.%1$s for each row execute function public.touch_updated_at()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- ежедневная очистка корзины теперь чистит и хотелки
do $$
begin
  if exists (select 1 from cron.job where jobname = 'mood-diary-purge') then
    perform cron.unschedule('mood-diary-purge');
  end if;
end $$;
select cron.schedule(
  'mood-diary-purge',
  '17 3 * * *',
  $job$
  delete from public.entries  where deleted_at < now() - interval '30 days';
  delete from public.med_logs where deleted_at < now() - interval '30 days';
  delete from public.metrics  where deleted_at < now() - interval '30 days';
  delete from public.tags     where deleted_at < now() - interval '30 days';
  delete from public.insights where deleted_at < now() - interval '30 days';
  delete from public.wishes   where deleted_at < now() - interval '30 days';
  delete from public.wish_categories where deleted_at < now() - interval '30 days';
  delete from public.nudges   where created_at < now() - interval '14 days';
  $job$
);
