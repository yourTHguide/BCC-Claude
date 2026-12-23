-- "Let the guest choose" (owner, 21 Dec 2026). From a booking's Change page
-- the owner ticks what the guest may do (cancel & refund, save as credit,
-- reschedule), optionally suggests a night, and sends one link. On the
-- guest's page: credit is done at once; a night that is on sale with seats
-- moves them at once; a refund, or a night that is off or full, waits for
-- the owner. Same reminders and 48 h credit as the other options.
alter table public.booking_options drop constraint if exists booking_options_reason_check;
alter table public.booking_options add constraint booking_options_reason_check check (reason in ('night_short', 'van2_short', 'date_proposal', 'owner_choice'));
-- What the guest may pick on an owner_choice link: any of refund, credit, move.
alter table public.booking_options add column if not exists allowed text[];
