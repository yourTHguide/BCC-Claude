-- Undo 20261222000001_owner_choice. Existing owner_choice rows must be
-- settled or deleted first, or the constraint will not apply.
alter table public.booking_options drop column if exists allowed;
alter table public.booking_options drop constraint if exists booking_options_reason_check;
alter table public.booking_options add constraint booking_options_reason_check check (reason in ('night_short', 'van2_short', 'date_proposal'));
