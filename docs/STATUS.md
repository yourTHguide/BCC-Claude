# What's live — Bangkok Club Crawl ops

One page for "is this actually running?". Checked against production on
**9 Dec 2026** (Supabase `cron.job`, `pg_trigger`, `event_dates`). When this
page and an older doc disagree, this page wins; update it when something changes.

## Seats and vans

- Every Club Crawl night has vans: **1 van = 10 seats, 2 vans = 20**. There is no 12-seat standard any more.
- New nights get 1 van / 10 seats automatically from the database trigger `bcc_night_van_defaults` (enabled), however they are created: weekly schedule, Add night, Bókun import, moved guests.
- 114 future nights: all at 10 or 20 seats.
- Older docs that mention 12 seats (Phase 2 release/report) are marked historical.

## Scheduled jobs (pg_cron, production)

| Job | When (Bangkok) | What | Source file |
|---|---|---|---|
| `van-reminder-7pm` | 7:00 PM daily | Owner email: vans + suggestion, money (est.), 8 PM checklist | `supabase/production/cron_van_reminders.sql` |
| `van-reminder-8pm` | 8:00 PM daily | Owner email, only if Van 2 is undecided or the checklist isn't done | same |
| `booking-options-timers` | hourly (:17) | Van-short options: 24 h reminder, 48 h credit | same |
| `review-requests` | 2:00 PM daily | Review emails for last night's checked-in website guests | same |
| `night-joins-recheck` | every 15 min | Re-checks /night entries against Bókun | same |
| `smc-email-retry` | every 5 min | Single Meet Club email retries | `cron_email_retry.sql` |
| `bokun-sync` | every 10 min | Bókun live import: new / changed / cancelled OTA bookings, night auto-open at 4+, Van 2 opens over 10 | `cron_bokun_sync.sql` |

Not scheduled:

- **9 AM Mission Control digest** (`mission-control-digest`): dropped 8 Dec 2026 on the owner's go-ahead (`cron_drop_daily_digest.sql`). To-dos stay on Mission Control; one 7 PM email is planned (Phase 3).

## Production SQL files

| File | State |
|---|---|
| `bcc_phase2_product_content.sql` | Applied 17 Nov 2026. Historical. |
| `bcc_phase2_capacity_12.sql` | Applied 17 Nov 2026, superseded 4 Dec 2026 (10/20 seats). Historical, do not re-run. |
| `cron_van_reminders.sql` | Applied (five jobs above; the digest job was dropped). |
| `cron_email_retry.sql` | Applied. |
| `cron_bokun_sync.sql` | Applied 8 Dec 2026 (live mode, `BOKUN_SYNC_MODE=live` on Vercel Production). |
| `cron_drop_daily_digest.sql` | Applied 8 Dec 2026. |

## Bókun live import and Van 2 (live since 8 Dec 2026)

Merged (PR #37, then the time-budget and NYE fixes on main). Runs every 10 minutes; each run stops by 45 s and the rest continues on the next run. Everything it does is written to `ops_activity` and shown on Mission Control ("What the system did"). Rules: `docs/BOKUN_SYNC_PLAN.md` → Live mode. Special nights (Halloween, NYE) take OTA guests on their date.

## Tonight page (live 9 Dec 2026)

`/dashboard/tonight/<night>` — opened from the Tonight card on Mission Control:
- 7 PM decision: guests, money in (website paid + OTA estimated from past payouts per platform, marked est.), usual night cost, margin, parties / solos / no-show rates, the van suggestion and the van panel.
- 8 PM checklist: host, Van 2 host (when Van 2 runs), meet-up, guest WhatsApp group, every venue told. Red to-do on Mission Control after 6 PM until done.
- Venues: message written for each route stop; one tap opens WhatsApp or LINE (per venue, remembered) with it ready, then Mark as told.
- Tables `venue_channels` and `venue_notices` (migration `20261214000001_tonight_venues.sql`) applied to production 9 Dec 2026, service-role only.

## Change booking panel (Phase 4, live 9 Dec 2026)

`/dashboard/booking/<bookings|ota_bookings>/<id>` — the **Change** button on every guest in the night panel and on the Bookings tab, the OTA guests listed in the van panel's options box, and each guest request (`/dashboard/requests`). Four options:
1. Cancel with refund — website: Stripe (or by hand without a card payment). OTA: "refund owed on the platform", an orange to-do on Mission Control until you tap Refund done.
2. Move now — website guest emailed. OTA moved to the real night (first date kept); the Bókun sync won't move it back; change it on the platform too.
3. Propose a date — website: the guest's choice link. OTA: a message to paste in the platform inbox.
4. Save as credit — website only (owner, 9 Dec 2026: OTA money stays with the platform).
Same-day rule: refunds locked from 7 PM on the night; the owner can override. No database change needed.

## /operator and /dashboard: shared core, first slice (Phase 5, live 9 Dec 2026)

Owner's choice 9 Dec 2026: first slice only, nothing removed yet.
- /operator home: Club Crawl "Needs you" (Mission Control's red and orange to-dos) and "What the system did"; today's nights open the Tonight screen (Club Crawl) or their night page (other brands).
- /operator night page: Club Crawl nights link to the Tonight screen.
- /operator Bookings: Club Crawl bookings (website and OTA) open the Change booking panel; other brands keep their own Reschedule / Cancel.
- Still duplicated, to retire later one at a time: the Bookings screens, the calendar / night panels.

## Host report

- Hosts must enter guests per venue for every route stop (0 allowed) before submitting. Same numbers as the live count on the Brief tab (`venue_counts`). From branch `bcc/ops-phase1`.
- Every host counts the whole group at each venue, not just their van (owner, 27 Dec 2026). Counts are never added: same number = settled; different = the owner picks on the report page (Mission Control to-do until then). The owner can also set a missing or wrong number (`venue_settled`, migration `20261227000001_venue_settled.sql`, applied to production 27 Dec 2026).

## Ops plan (owner decisions 8 Dec 2026)

Mockups: https://claude.ai/artifact/GwUizCzT3egV6fKhNkYjtt

1. Quick wins (this branch): host report counts, 12 → 10 docs, this page, 9 AM digest dropped.
2. Bókun automatic import; Van 2 opens for sale over 10; 7 PM rule (Van 2 needs 4; 11–12 total with Van 2 short → one bigger van, 12 seats).
3. Mission Control hub: 7 PM decision, 8 PM checklist, venue messages by WhatsApp or LINE, one 7 PM email.
4. One Change booking panel (4 options) for website and OTA bookings.
5. `/operator` (all BNT) and `/dashboard` (Club Crawl) on one shared core — first slice built (links both doors to the same screens).
