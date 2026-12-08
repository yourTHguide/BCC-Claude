-- Drop the 9 AM Mission Control digest email — PRODUCTION. APPLIED 8 Dec 2026
-- (owner go-ahead in chat; cron.unschedule returned true).
-- Owner decision 8 Dec 2026: no 9 AM email; Mission Control (the dashboard)
-- and one 7 PM email cover the day. The 7 PM / 8 PM van emails keep running.
-- Run only with the owner's go-ahead. Expected result: one row, true.
-- Undo: re-run the mission-control-digest block in cron_van_reminders.sql.

SELECT cron.unschedule('mission-control-digest');
