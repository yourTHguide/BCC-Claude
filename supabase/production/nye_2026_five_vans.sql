-- Run in production on 18 Dec 2026: NYE CRAWL is 5 vans / 50 seats (31 booked at the time).
-- NYE 2026 (owner, 18 Dec 2026): 5 vans, 50 seats. Van 2 counts as on sale
-- (the newest van, Van 5, is open). Run after 20261218000001_more_vans.sql.
update public.event_dates e
set van_count = 5, big_vans = 0, van2_state = 'open', capacity = 50
from public.products p
where p.id = e.product_id and p.slug = 'bangkok-club-crawl'
  and e.event_date = '2026-12-31' and e.night_slug = 'nye-crawl';
