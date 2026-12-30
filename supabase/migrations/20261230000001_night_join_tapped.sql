-- Guests page: when a checked-in guest taps "Join the WhatsApp group".
alter table public.night_joins add column if not exists joined_at timestamptz;
