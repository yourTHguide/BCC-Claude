-- Rollback for 20261213000001_ops_activity.sql. Set BOKUN_SYNC_MODE back to
-- shadow (or remove it) first, so nothing writes to the table.
drop table if exists public.ops_activity;
