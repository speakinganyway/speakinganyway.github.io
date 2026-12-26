-- 0007: «Банка вкусняшек» по ошибке попала в дневник (она нужна в боте homie) — убираем.
-- То же, что 0006_wish_jar.down.sql: копия таблиц в backup, удаление таблиц, прежняя ночная очистка.
create schema if not exists backup;
create table if not exists backup.wish_categories_0006 as select * from public.wish_categories;
create table if not exists backup.wishes_0006 as select * from public.wishes;
drop table if exists public.wishes;
drop table if exists public.wish_categories;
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
  delete from public.nudges   where created_at < now() - interval '14 days';
  $job$
);
