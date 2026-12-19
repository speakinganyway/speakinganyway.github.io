-- В новых проектах Supabase service_role не получает права на новые таблицы автоматически.
-- Функции ходят в базу только через service_role, поэтому выдаём права ей (anon/authenticated по-прежнему без доступа).
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
