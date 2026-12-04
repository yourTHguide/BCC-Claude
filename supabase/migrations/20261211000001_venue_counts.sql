-- Guests at each venue (owner, 4 Dec 2026): the number we settle with each
-- venue. Each host counts their own guests (their van) on arrival at every
-- stop; hosts are not counted. Server-only (RLS, no policies).
create table if not exists public.venue_counts (
  event_id     uuid not null references public.event_dates(id) on delete cascade,
  host_user_id uuid not null references public.admin_users(user_id) on delete cascade,
  host_name    text not null,
  venue_key    text not null,          -- venue1 … venue4 (route slot)
  venue        text not null,          -- name at the time
  guests       integer not null check (guests >= 0 and guests <= 200),
  updated_at   timestamptz not null default now(),
  primary key (event_id, host_user_id, venue_key)
);
alter table public.venue_counts enable row level security;
