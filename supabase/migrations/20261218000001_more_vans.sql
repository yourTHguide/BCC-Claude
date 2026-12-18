-- Applied in production (oomhftxgvikzxlvqdcmr) on 18 Dec 2026, before merge.
-- Up to 5 vans a night (owner, 18 Dec 2026). Additive only; the code before
-- this change keeps working with it.
-- - van_count 1–5 (was 1 or 2): 10 seats a van, 50 for New Year's Eve.
-- - big_vans: how many of the night's vans are bigger (12 seats). The first
--   big_vans vans are the bigger ones. Used when the newest van is short of 4
--   and its guests fit into the vans before it.
-- - extra_hosts: the hosts of Van 3, 4 and 5, in that order (Van 1 is
--   host_assigned, Van 2 host_assigned_2).
-- van2_state now means the state of the newest van (open / running / closed);
-- vans before it are running.

alter table public.event_dates drop constraint if exists event_dates_van_count_check;
alter table public.event_dates add constraint event_dates_van_count_check check (van_count is null or van_count between 1 and 5);

alter table public.event_dates
  add column if not exists big_vans integer not null default 0 check (big_vans between 0 and 5),
  add column if not exists extra_hosts text[] not null default '{}';

-- One bigger van used to be stored as 1 van with capacity 12.
update public.event_dates set big_vans = 1 where van_count = 1 and capacity = 12 and big_vans = 0;
