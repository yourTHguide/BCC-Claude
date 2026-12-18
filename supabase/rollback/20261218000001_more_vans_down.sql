-- Rollback for 20261218000001_more_vans.sql. First bring every night back to
-- 1 or 2 vans (Vans box) — the old check refuses 3–5.
alter table public.event_dates drop column if exists extra_hosts;
alter table public.event_dates drop column if exists big_vans;
alter table public.event_dates drop constraint if exists event_dates_van_count_check;
alter table public.event_dates add constraint event_dates_van_count_check check (van_count is null or van_count in (1, 2));
