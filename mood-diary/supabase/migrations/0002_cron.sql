-- Планировщик: раз в минуту будим функцию tick (напоминания, сигналы, недельный анализ),
-- раз в сутки окончательно удаляем то, что пролежало в корзине больше 30 дней.
--
-- Перед запуском один раз пропишите адрес функций своего проекта:
--   insert into public.app_config(key, value)
--   values ('functions_url', 'https://<project-ref>.supabase.co/functions/v1')
--   on conflict (key) do update set value = excluded.value;

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'mood-diary-tick') then
    perform cron.unschedule('mood-diary-tick');
  end if;
  if exists (select 1 from cron.job where jobname = 'mood-diary-purge') then
    perform cron.unschedule('mood-diary-purge');
  end if;
end $$;

select cron.schedule(
  'mood-diary-tick',
  '* * * * *',
  $job$
  select net.http_post(
    url := (select value from public.app_config where key = 'functions_url') || '/tick',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select value from public.app_config where key = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  )
  where exists (select 1 from public.app_config where key = 'functions_url');
  $job$
);

select cron.schedule(
  'mood-diary-purge',
  '17 3 * * *',
  $job$
  delete from public.entries  where deleted_at < now() - interval '30 days';
  delete from public.med_logs where deleted_at < now() - interval '30 days';
  delete from public.metrics  where deleted_at < now() - interval '30 days';
  delete from public.tags     where deleted_at < now() - interval '30 days';
  delete from public.insights where deleted_at < now() - interval '30 days';
  delete from public.nudges   where created_at < now() - interval '14 days';
  $job$
);
