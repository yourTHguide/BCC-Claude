-- "Move and charge the difference" (owner, 28 Dec 2026). One row per request:
-- the guest pays the difference by the deadline and is then moved
-- automatically; otherwise nothing changes. While a request is open its seats
-- are held on the target night (until hold_until). At most one open request
-- per booking. Server-only (RLS, no policies).
create table if not exists public.booking_upgrades (
  id                 uuid primary key default gen_random_uuid(),
  booking_id         uuid not null references public.bookings(id) on delete cascade,
  token              text not null unique,
  from_event_id      uuid not null references public.event_dates(id) on delete cascade,
  target_event_id    uuid not null references public.event_dates(id) on delete cascade,
  target_event_date  date not null,
  target_night_slug  text not null,
  quantity           integer not null check (quantity > 0),
  amount_thb         integer not null check (amount_thb >= 20),
  old_total_paid     numeric not null,
  message            text,
  deadline           timestamptz not null,
  hold_until         timestamptz not null,   -- the deadline, or a little later while the guest is paying
  status             text not null default 'open' check (status in ('open', 'paid', 'cancelled', 'declined')),
  stripe_session_id  text,
  session_expires_at timestamptz,
  stripe_payment_id  text,
  paid_at            timestamptz,
  moved_at           timestamptz,
  refunded_at        timestamptz,
  created_by         text,
  created_at         timestamptz not null default now()
);
create unique index if not exists booking_upgrades_one_open on public.booking_upgrades (booking_id) where status = 'open';
create index if not exists booking_upgrades_target on public.booking_upgrades (target_event_id) where status = 'open';
create index if not exists booking_upgrades_booking on public.booking_upgrades (booking_id);
alter table public.booking_upgrades enable row level security;
