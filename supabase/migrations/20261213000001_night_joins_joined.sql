-- Guest check-in page (owner, 5 Dec 2026): know who already joined the
-- WhatsApp group from /night, and who saw the Join button, so the owner only
-- sends the link by hand to guests who need it. A guest filling in twice
-- (same phone, same night) is kept as one entry; earlier names are kept.
alter table public.night_joins add column if not exists joined_at timestamptz;
alter table public.night_joins add column if not exists saw_join_at timestamptz;
alter table public.night_joins add column if not exists other_names text;
