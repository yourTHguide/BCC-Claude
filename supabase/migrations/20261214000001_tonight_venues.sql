-- Tonight checklist (ops Phase 3, 9 Dec 2026). Two new tables, nothing
-- existing changes. APPLIED to production 9 Dec 2026 (owner go-ahead).
--   venue_channels  how each venue gets tonight's numbers: its WhatsApp or
--                   LINE group (owner, 8 Dec 2026). Keyed by the venue name
--                   used in event_dates.venue_route.
--   venue_notices   which venues were told about a night, and when.
create table if not exists public.venue_channels (
  venue      text primary key,
  channel    text not null default 'whatsapp' check (channel in ('whatsapp', 'line')),
  updated_at timestamptz not null default now()
);
alter table public.venue_channels enable row level security;   -- service role only

create table if not exists public.venue_notices (
  event_id  uuid not null references public.event_dates(id) on delete cascade,
  venue_key text not null check (venue_key in ('venue1', 'venue2', 'venue3', 'venue4')),
  venue     text not null,
  channel   text not null check (channel in ('whatsapp', 'line', 'other')),
  sent_at   timestamptz not null default now(),
  sent_by   text,
  primary key (event_id, venue_key)
);
alter table public.venue_notices enable row level security;   -- service role only
