# What's live — Bangkok Club Crawl ops

One page for "is this actually running?". Checked against production on
**8 Dec 2026** (Supabase `cron.job`, `pg_trigger`, `event_dates`). When this
page and an older doc disagree, this page wins; update it when something changes.

## Seats and vans

- Every Club Crawl night has vans: **1 van = 10 seats, 2 vans = 20**. There is no 12-seat standard any more.
- New nights get 1 van / 10 seats automatically from the database trigger `bcc_night_van_defaults` (enabled), however they are created: weekly schedule, Add night, Bókun import, moved guests.
- 114 future nights: all at 10 or 20 seats.
- Older docs that mention 12 seats (Phase 2 release/report) are marked historical.

## Scheduled jobs (pg_cron, production)

| Job | When (Bangkok) | What | Source file |
|---|---|---|---|
| `van-reminder-7pm` | 7:00 PM daily | Owner email: tonight's van numbers | `supabase/production/cron_van_reminders.sql` |
| `van-reminder-8pm` | 8:00 PM daily | Owner email, only if Van 2 is still open with guests | same |
| `booking-options-timers` | hourly (:17) | Van-short options: 24 h reminder, 48 h credit | same |
| `review-requests` | 2:00 PM daily | Review emails for last night's checked-in website guests | same |
| `night-joins-recheck` | every 15 min | Re-checks /night entries against Bókun | same |
| `smc-email-retry` | every 5 min | Single Meet Club email retries | `cron_email_retry.sql` |

Not scheduled:

- **9 AM Mission Control digest** (`mission-control-digest`): dropped 8 Dec 2026 on the owner's go-ahead (`cron_drop_daily_digest.sql`). To-dos stay on Mission Control; one 7 PM email is planned (Phase 3).
- **Bókun sync** (`cron_bokun_sync.sql`): not applied. Runs only when started by hand from the dashboard (36 runs so far, last 8 Dec 2026). Automatic import every 10 minutes is approved and planned for ops Phase 2.

## Production SQL files

| File | State |
|---|---|
| `bcc_phase2_product_content.sql` | Applied 17 Nov 2026. Historical. |
| `bcc_phase2_capacity_12.sql` | Applied 17 Nov 2026, superseded 4 Dec 2026 (10/20 seats). Historical, do not re-run. |
| `cron_van_reminders.sql` | Applied (five jobs above; the digest job was dropped). |
| `cron_email_retry.sql` | Applied. |
| `cron_bokun_sync.sql` | **Not applied.** |
| `cron_drop_daily_digest.sql` | Applied 8 Dec 2026. |

## Bókun live import and Van 2 (branch `bcc/ops-phase2`, not live yet)

Table `ops_activity` (migration `20261213000001_ops_activity.sql`) applied to production 8 Dec 2026: empty, service-role only. Still to do: merge, `BOKUN_SYNC_MODE=live` on Vercel Production, then the 10-minute schedule (`cron_bokun_sync.sql`). Rules: `docs/BOKUN_SYNC_PLAN.md` → Live mode. 7 PM email and van panel now show the suggestion (Van 2 needs 4; 11–12 with Van 2 short → one bigger van, 12 seats).

## Host report

- Hosts must enter guests per venue for every route stop (0 allowed) before submitting. Same numbers as the live count on the Brief tab (`venue_counts`). From branch `bcc/ops-phase1`.

## Ops plan (owner decisions 8 Dec 2026)

Mockups: https://claude.ai/artifact/GwUizCzT3egV6fKhNkYjtt

1. Quick wins (this branch): host report counts, 12 → 10 docs, this page, 9 AM digest dropped.
2. Bókun automatic import; Van 2 opens for sale over 10; 7 PM rule (Van 2 needs 4; 11–12 total with Van 2 short → one bigger van, 12 seats).
3. Mission Control hub: 7 PM decision, 8 PM checklist, venue messages by WhatsApp or LINE, one 7 PM email.
4. One Change booking panel (4 options) for website and OTA bookings.
5. `/operator` (all BNT) and `/dashboard` (Club Crawl) on one shared core.
