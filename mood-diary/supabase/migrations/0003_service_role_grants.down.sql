-- Откат 0003 (функции снова потеряют доступ к таблицам — откатывать только вместе с заменой способа доступа)
alter default privileges in schema public revoke select, insert, update, delete on tables from service_role;
revoke select, insert, update, delete on all tables in schema public from service_role;
