// Ops Phase 5, first slice: /operator opens the same Club Crawl screens as
// /dashboard (Tonight, Change booking, Mission Control) — built once.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { FakeDb } from './helpers/fakeDb.ts'

delete process.env.VERCEL_ENV
globalThis.fetch = (async () => { throw new Error('network is blocked in this test') }) as typeof fetch

const { loadBookingsPage, parseFilters } = await import('../lib/operator/bookings.ts')
const { getTodaysEvents } = await import('../lib/operator/queue.ts')
const { getEventInstance } = await import('../lib/operator/eventOps.ts')

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
let db: FakeDb
beforeEach(() => {
  db = new FakeDb()
  Object.assign(globalThis as any, { __db: db, __mail: { sent: [], next: [] }, __admin: undefined })
  db.insertRow('products', { id: 'p-bcc', slug: 'bangkok-club-crawl', name: 'Bangkok Club Crawl', status: 'active', default_start_time: '21:30:00' })
  db.insertRow('products', { id: 'p-smc', slug: 'single-meet-club', name: 'Single Meet Club', status: 'active', default_start_time: '19:00:00' })
  db.insertRow('event_dates', { id: 'e-bcc', product_id: 'p-bcc', event_date: today, night_slug: 'tgif', night_name: 'TGIF Bangkok', is_open: true, capacity: 10 })
  db.insertRow('event_dates', { id: 'e-smc', product_id: 'p-smc', event_date: today, night_slug: 'smc', night_name: 'Single Meet Club', is_open: true, capacity: 30 })
  db.insertRow('bookings', { id: 'w-bcc', event_id: 'e-bcc', product_id: 'p-bcc', event_date: today, night_slug: 'tgif', night_name: 'TGIF Bangkok', status: 'confirmed', quantity: 2, guest_name: 'A', total_paid: 2400, created_at: '2026-11-01T00:00:00Z' })
  db.insertRow('bookings', { id: 'w-smc', event_id: 'e-smc', product_id: 'p-smc', event_date: today, night_slug: 'smc', night_name: 'Single Meet Club', status: 'confirmed', quantity: 1, guest_name: 'B', total_paid: 900, created_at: '2026-11-01T00:00:00Z' })
  db.insertRow('ota_bookings', { id: 'o-bcc', event_date: today, night_slug: 'tgif', source: 'airbnb', quantity: 2, guest_name: 'C', created_at: '2026-11-01T00:00:00Z' })
})

test('bookings: Club Crawl website and OTA bookings are flagged for the shared Change booking panel; other brands are not', async () => {
  const d = await loadBookingsPage(parseFilters({ period: 'upcoming', status: 'all' }))
  const rows = d.groups.flatMap((g) => g.rows)
  const flag = Object.fromEntries(rows.map((r) => [r.id, r.isClubCrawl]))
  assert.deepEqual(flag, { 'w-bcc': true, 'o-bcc': true, 'w-smc': false })
})

test('home and night page: tonight\'s Club Crawl night is flagged for the shared Tonight screen', async () => {
  const t = await getTodaysEvents()
  assert.deepEqual(Object.fromEntries(t.map((e) => [e.id, e.isClubCrawl])), { 'e-bcc': true, 'e-smc': false })
  assert.equal((await getEventInstance('e-bcc'))!.isClubCrawl, true)
  assert.equal((await getEventInstance('e-smc'))!.isClubCrawl, false)
})

// /dashboard Bookings tab (9 Dec 2026): website + imported bookings in one
// list, Club Crawl only, searchable by name / code / date, with what the
// guest filled in on /night and the phone from the Bókun copy.
test('dashboard Bookings tab: Club Crawl only, search by name, code and date, guest info attached', async () => {
  db.insertRow('ota_bookings', { id: 'o-2', event_date: today, night_slug: 'tgif', source: 'gyg', quantity: 1, guest_name: 'Dana Smith', booking_ref: 'GYGXYZ123', created_at: '2026-11-02T00:00:00Z' })
  db.insertRow('bokun_bookings', { bokun_booking_id: 'b1', bokun_code: 'BCC-T1', platform_code: 'GYGXYZ123', phone: '+44 7700 900123', status: 'CONFIRMED', event_date: today })
  db.insertRow('night_joins', { id: 'j1', status: 'matched', match_kind: 'ota_bookings', booking_id: 'o-2', name: 'Dana', email: 'dana@example.com', phone: '+447700900123', created_at: '2026-11-03T00:00:00Z' })
  const ids = async (sp: Record<string, string>) => (await loadBookingsPage({ ...parseFilters({ period: 'upcoming', status: 'all', ...sp }), clubCrawlOnly: true })).groups.flatMap((g) => g.rows.map((r) => r.id)).sort()

  assert.deepEqual(await ids({}), ['o-2', 'o-bcc', 'w-bcc'])                 // Single Meet Club left out
  assert.deepEqual(await ids({ q: 'dana' }), ['o-2'])                        // name
  assert.deepEqual(await ids({ q: 'gygxyz' }), ['o-2'])                      // platform code
  assert.deepEqual(await ids({ q: 'dana@example.com' }), ['o-2'])            // what they filled in on /night
  assert.deepEqual(await ids({ source: 'gyg' }), ['o-2'])                    // platform filter
  const [y, m, d] = today.split('-').map(Number)
  const dayMonth = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).toLowerCase()
  assert.deepEqual(await ids({ q: dayMonth }), ['o-2', 'o-bcc', 'w-bcc'])   // date, e.g. "9 dec"
  assert.deepEqual(await ids({ q: today }), ['o-2', 'o-bcc', 'w-bcc'])

  const row = (await loadBookingsPage({ ...parseFilters({ period: 'upcoming', status: 'all', q: 'dana' }), clubCrawlOnly: true })).groups[0].rows[0]
  assert.equal(row.code, 'GYGXYZ123')
  assert.equal(row.phone, '+44 7700 900123')
  assert.equal(row.guestInfo?.email, 'dana@example.com')
  const web = (await loadBookingsPage({ ...parseFilters({ period: 'upcoming', status: 'all', q: 'TGIF' }), clubCrawlOnly: true })).groups.flatMap((g) => g.rows).find((r) => r.id === 'w-bcc')!
  assert.equal(web.code, 'BAN-WBCC')  // same reference the guest's ticket email shows
})
