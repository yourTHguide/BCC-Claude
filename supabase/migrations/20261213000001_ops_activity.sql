-- Ops activity (8 Dec 2026). One new table, nothing existing changes.
-- APPLIED to production 8 Dec 2026 (owner go-ahead).
-- What the system did by itself (Bókun auto-import, Van 2 auto-open, night
-- auto-open, alerts), for Mission Control's "What the system did today" and
-- so each automatic step happens only once per night:
--   once_key  set for one-off steps, e.g. 'van2_open:<event id>'. If the owner
--             later undoes it (closes Van 2, switches the night OFF), the
--             system never does it again for that night.
create table if not exists public.ops_activity (
  id         uuid primary key default gen_random_uuid(),
  at         timestamptz not null default now(),
  source     text not null,          -- 'bokun_sync' | 'vans'
  kind       text not null,          -- imported | guests_changed | moved | cancelled | night_opened | van2_opened | over_capacity | needs_owner
  event_id   uuid references public.event_dates(id) on delete set null,
  event_date date,
  ref        text,                   -- booking code, if any
  summary    text not null,
  detail     jsonb not null default '{}'::jsonb,
  once_key   text unique
);
create index if not exists ops_activity_at_idx on public.ops_activity (at desc);
alter table public.ops_activity enable row level security;   -- service role only
