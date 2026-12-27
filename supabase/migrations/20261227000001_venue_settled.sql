-- One guest number per venue (owner, 27 Dec 2026). Every host counts the whole
-- group at each venue, so hosts' counts are never added. When they differ, or
-- a count is missing or wrong, the owner sets the number to settle here. The
-- hosts' own counts in venue_counts are never changed. Server-only (RLS, no
-- policies).
create table if not exists public.venue_settled (
  event_id   uuid not null references public.event_dates(id) on delete cascade,
  venue_key  text not null check (venue_key in ('venue1', 'venue2', 'venue3', 'venue4')),
  venue      text not null,          -- name at the time
  guests     integer not null check (guests >= 0 and guests <= 200),
  set_by     text not null,
  updated_at timestamptz not null default now(),
  primary key (event_id, venue_key)
);
alter table public.venue_settled enable row level security;
