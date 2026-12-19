-- Откат 0004
drop trigger if exists metrics_fill_defaults on public.metrics;
drop trigger if exists tags_fill_defaults on public.tags;
drop function if exists public.metrics_fill_defaults();
drop function if exists public.tags_fill_defaults();
