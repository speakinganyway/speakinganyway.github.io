-- Дневник настроения: схема базы данных
-- Все таблицы закрыты RLS без политик: читать и писать может только сервер
-- (edge-функции с service role). Публичный anon-ключ ничего не видит.

create extension if not exists pgcrypto;

-- ───────────────────────── пользователи ─────────────────────────
create table if not exists public.users (
  id               bigint primary key,              -- Telegram user id
  chat_id          bigint,                          -- куда слать сообщения
  first_name       text,
  username         text,
  role             text not null default 'owner' check (role in ('owner', 'trusted')),
  tz               text not null default 'Europe/Moscow',
  settings         jsonb not null default '{}'::jsonb,
  health_token     text unique default encode(gen_random_bytes(18), 'hex'),
  trusted_user_id  bigint,                          -- близкий человек (муж)
  trust_invite_code text unique,
  paused_until     date,                            -- «пауза напоминаний» до даты включительно
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ───────────────────────── пункты дневника ─────────────────────────
create table if not exists public.metrics (
  id         uuid primary key default gen_random_uuid(),
  user_id    bigint not null references public.users(id) on delete cascade,
  name       text not null,
  emoji      text not null default '',
  kind       text not null default 'scale' check (kind in ('scale', 'number', 'bool')),
  min_value  numeric not null default 1,
  max_value  numeric not null default 10,
  step       numeric not null default 1,
  min_label  text not null default '',
  max_label  text not null default '',
  unit       text not null default '',
  polarity   text not null default 'high' check (polarity in ('high', 'low', 'mid', 'none')),
  role       text not null default '',              -- mood / energy / anxiety / ... для анализа фаз
  context    text not null default 'daily' check (context in ('daily', 'med')),
  sort       int not null default 0,
  archived   boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists metrics_user on public.metrics(user_id);

-- ───────────────────────── теги / события дня ─────────────────────────
create table if not exists public.tags (
  id         uuid primary key default gen_random_uuid(),
  user_id    bigint not null references public.users(id) on delete cascade,
  name       text not null,
  emoji      text not null default '',
  sort       int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists tags_user on public.tags(user_id);

-- ───────────────────────── записи дневника (одна на день) ─────────────────────────
create table if not exists public.entries (
  id         uuid primary key default gen_random_uuid(),
  user_id    bigint not null references public.users(id) on delete cascade,
  day        date not null,
  vals       jsonb not null default '{}'::jsonb,    -- { "<metric_id>": число }
  tag_ids    uuid[] not null default '{}',
  note       text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists entries_user_day on public.entries(user_id, day) where deleted_at is null;

-- ───────────────────────── таблетки: до / приём / после ─────────────────────────
create table if not exists public.med_logs (
  id          uuid primary key default gen_random_uuid(),
  user_id     bigint not null references public.users(id) on delete cascade,
  day         date not null,
  before_vals jsonb not null default '{}'::jsonb,
  before_note text not null default '',
  before_at   timestamptz,
  taken_at    timestamptz,
  after_vals  jsonb not null default '{}'::jsonb,
  after_note  text not null default '',
  after_at    timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create unique index if not exists med_logs_user_day on public.med_logs(user_id, day) where deleted_at is null;

-- ───────────────────────── Apple Health (через Быстрые команды) ─────────────────────────
create table if not exists public.health_daily (
  user_id     bigint not null references public.users(id) on delete cascade,
  day         date not null,
  steps       int,
  sleep_hours numeric(5, 2),
  active_kcal int,
  resting_hr  int,
  hrv         numeric(6, 1),
  mindful_min int,
  extra       jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  primary key (user_id, day)
);

-- ───────────────────────── напоминания (состояние повторов) ─────────────────────────
create table if not exists public.nudges (
  user_id         bigint not null references public.users(id) on delete cascade,
  kind            text not null,          -- meds / after_med / diary / daily_check / ai_weekly
  day             date not null,
  sent_count      int not null default 0,
  next_at         timestamptz not null default now(),
  done            boolean not null default false,
  last_variant    int,
  last_message_id bigint,
  created_at      timestamptz not null default now(),
  primary key (user_id, kind, day)
);
create index if not exists nudges_due on public.nudges(next_at) where not done;

-- ───────────────────────── тревожные сигналы, отправленные близкому ─────────────────────────
create table if not exists public.alerts (
  id         uuid primary key default gen_random_uuid(),
  user_id    bigint not null references public.users(id) on delete cascade,
  kind       text not null,
  message    text not null,
  details    jsonb not null default '{}'::jsonb,
  sent_to    bigint,
  created_at timestamptz not null default now()
);
create index if not exists alerts_user on public.alerts(user_id, created_at desc);

-- ───────────────────────── еженедельный анализ нейросетью ─────────────────────────
create table if not exists public.insights (
  id           uuid primary key default gen_random_uuid(),
  user_id      bigint not null references public.users(id) on delete cascade,
  period_start date not null,
  period_end   date not null,
  status       text not null default 'pending' check (status in ('pending', 'done', 'error')),
  content      text not null default '',
  model        text not null default '',
  created_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create index if not exists insights_user on public.insights(user_id, created_at desc);

-- ───────────────────────── служебные настройки ─────────────────────────
create table if not exists public.app_config (
  key   text primary key,
  value text not null
);
insert into public.app_config(key, value)
values ('cron_secret', encode(gen_random_bytes(24), 'hex'))
on conflict (key) do nothing;

-- ───────────────────────── updated_at ─────────────────────────
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['users', 'metrics', 'tags', 'entries', 'med_logs'] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s', t);
    execute format('create trigger touch_%1$s before update on public.%1$s for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- ───────────────────────── безопасность ─────────────────────────
do $$
declare t text;
begin
  foreach t in array array['users', 'metrics', 'tags', 'entries', 'med_logs', 'health_daily',
                           'nudges', 'alerts', 'insights', 'app_config'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
