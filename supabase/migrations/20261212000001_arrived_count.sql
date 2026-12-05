-- Group check-in (owner, 5 Dec 2026): how many people of a booking actually
-- arrived. Null = older rows: 'checked_in' means the whole booking came.
alter table public.bookings add column if not exists arrived_count integer check (arrived_count is null or arrived_count >= 0);
alter table public.ota_bookings add column if not exists arrived_count integer check (arrived_count is null or arrived_count >= 0);
