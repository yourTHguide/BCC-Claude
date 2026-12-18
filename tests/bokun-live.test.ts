// Bókun LIVE sync + Van 2 rules (owner, 8 Dec 2026). Real lib code, in-memory
// database, Bókun answered by a stub fetch, email recorded. No network.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { FakeDb } from './helpers/fakeDb.ts'

process.env.BOKUN_ACCESS_KEY = 'test-access'
process.env.BOKUN_SECRET_KEY = 'test-secret'
process.env.RESEND_FROM = 'test@example.test'
process.env.ADMIN_NOTIFY_EMAIL = 'owner@example.test'
delete process.env.BOKUN_AUTO_OPEN_MIN_GUESTS
delete process.env.VERCEL_ENV

const { runBokunSync } = await import('../lib/bokun/sync.ts')
const { vanAdvice, vanStatus, splitVans, vanSeats } = await import('../lib/vans.ts')
const vansRoute = await import('../app/api/admin/vans/[eventId]/route.ts')

// "Now": Wed 24 Feb 2027, noon Bangkok. Fri 5 Mar is in the future.
const NOW = new Date('2027-02-24T05:00:00Z')
const TODAY = '2027-02-24'
const FRI = '2027-03-05'
const SAT = '2027-03-06'
const PAST = '2027-02-19'
const ms = (d: string) => Date.parse(d + 'T00:00:00Z')
const bk = (id: number, date: string, guests = 1, status = 'CONFIRMED') => ({
  id, confirmationCode: `ABNB-${id}`, externalBookingReference: `TA${id}`, bookingChannel: { title: 'Airbnb' },
  customer: { firstName: 'Test', lastName: `Guest${id}` },
  productBookings: [{ status, startDate: ms(date), totalParticipants: guests, product: { id: 1070079 } }],
})

let db: FakeDb
let bokun: any[]
const mail = () => (globalThis as any).__mail.sent as any[]
beforeEach(() => {
  process.env.BOKUN_SYNC_MODE = 'live'
  db = new FakeDb()
  Object.assign(globalThis as any, { __db: db, __mail: { sent: [], next: [] }, __admin: { userId: 'o', role: 'owner', email: 'o@example.test', displayName: 'Guide' } })
  db.insertRow('products', { id: 'p-bcc', slug: 'bangkok-club-crawl', default_start_time: '21:30:00' })
  db.insertRow('event_dates', { id: 'n-fri', product_id: 'p-bcc', event_date: FRI, night_slug: 'tgif', night_name: 'TGIF Bangkok', is_open: false, capacity: 10, van_count: 1, van2_state: 'open' })
  bokun = []
  globalThis.fetch = (async (_url: string, init: any) => {
    const body = JSON.parse(init.body)
    return new Response(JSON.stringify({ totalHits: bokun.length, items: body.page === 1 ? bokun : [] }), { status: 200 })
  }) as any
})
let tick = 0
const run = () => runBokunSync(db as any, 'schedule', new Date(NOW.getTime() + (++tick) * 600_000))
const ota = (ref: string) => db.tables.ota_bookings.find((o) => o.booking_ref === ref)
const fri = () => db.tables.event_dates.find((e) => e.id === 'n-fri')

test('shadow is still the default: without BOKUN_SYNC_MODE=live nothing on the dashboard changes', async () => {
  delete process.env.BOKUN_SYNC_MODE
  bokun = [bk(1, FRI, 5)]
  const r = await run()
  assert.deepEqual([r.ok, r.mode], [true, 'shadow'])
  assert.equal(db.tables.ota_bookings?.length ?? 0, 0)
  assert.equal(fri().is_open, false)
})

test('live: imports new bookings (night created OFF if missing), opens a night at 4 OTA guests once, emails the owner', async () => {
  bokun = [bk(1, FRI, 3), bk(2, FRI, 2), bk(3, SAT, 2), bk(4, PAST, 2)]
  const r = await run()
  assert.equal(r.ok, true, r.error)
  assert.equal(r.mode, 'live')
  assert.deepEqual([ota('TA1').quantity, ota('TA2').event_date, ota('TA3').event_date], [3, FRI, SAT])
  assert.equal(ota('TA4'), undefined, 'past nights are never changed')
  const sat = db.tables.event_dates.find((e) => e.event_date === SAT)
  assert.deepEqual([sat.is_open, sat.capacity, sat.van_count], [false, 10, 1], 'Saturday created OFF with 1 van')
  assert.equal(fri().is_open, true, '5 OTA guests → Friday switched ON')
  assert.ok(db.tables.ops_activity.some((a) => a.kind === 'night_opened' && a.event_id === 'n-fri'))
  assert.equal(mail().length, 1)
  assert.match(mail()[0].html, /switched ON for website booking/)

  // The owner switches Friday OFF again: the sync leaves it OFF.
  fri().is_open = false
  await run()
  assert.equal(fri().is_open, false, 'never re-opened after the owner closed it')
  assert.equal(db.tables.ota_bookings.length, 3, 'nothing imported twice')
})

test('live: guest count, cancellation and date changes follow Bókun; a night the team moved is flagged, not moved', async () => {
  bokun = [bk(1, FRI, 2), bk(2, FRI, 1), bk(3, FRI, 1), bk(5, FRI, 1)]
  await run()
  // Team moves TA5 to Saturday by hand.
  Object.assign(ota('TA5'), { event_date: SAT, night_slug: 'saturday-signature', booking_status: 'rescheduled', booked_for_date: FRI })
  mail().length = 0

  bokun = [bk(1, FRI, 4), bk(2, FRI, 1, 'CANCELLED'), bk(3, SAT, 1), bk(5, '2027-03-12', 1)]
  const r = await run()
  assert.equal(r.ok, true, r.error)
  assert.equal(ota('TA1').quantity, 4, 'Bókun guest count used')
  assert.equal(ota('TA2').booking_status, 'refunded', 'cancelled before the night: seat freed, record kept')
  assert.match(ota('TA2').notes, /Cancelled in Bókun/)
  assert.deepEqual([ota('TA3').event_date, ota('TA3').booking_status ?? null], [SAT, null], 'date changed in Bókun → moved, not a reschedule')
  assert.deepEqual([ota('TA5').event_date, ota('TA5').booking_status], [SAT, 'rescheduled'], 'the team’s move is kept')
  const flag = db.tables.ops_activity.find((a) => a.kind === 'needs_owner')
  assert.match(flag.summary, /TA5: you moved it to 2027-03-06, but Bókun now has it on 2027-03-12/)
  assert.equal(mail().length, 1)
  await run()
  assert.equal(db.tables.ops_activity.filter((a) => a.kind === 'needs_owner').length, 1, 'flagged once')
})

test('live: a cancellation on the night itself is left for the owner', async () => {
  db.insertRow('event_dates', { id: 'n-today', product_id: 'p-bcc', event_date: TODAY, night_slug: 'club-crawl', night_name: 'Bangkok Club Crawl', is_open: true, capacity: 10, van_count: 1 })
  bokun = [bk(7, TODAY, 2)]
  await run()
  bokun = [bk(7, TODAY, 2, 'CANCELLED')]
  await run()
  assert.equal(ota('TA7').booking_status ?? null, null, 'not changed: same-day cancellations are non-refundable')
  assert.ok(db.tables.ops_activity.some((a) => a.kind === 'needs_owner' && /on the night itself/.test(a.summary)))
})

test('live: over 10 guests Van 2 goes on sale once; never again after the owner goes back to 1 van; one alert when over the seats', async () => {
  db.insertRow('bookings', { id: 'w1', event_date: FRI, night_slug: 'tgif', status: 'confirmed', quantity: 6, created_at: '2027-02-01T00:00:00Z' })
  bokun = [bk(1, FRI, 3), bk(2, FRI, 2)]
  await run()
  assert.deepEqual([fri().van_count, fri().van2_state, fri().capacity], [2, 'open', 20], '11 guests → 2 vans, 20 seats')
  assert.match(mail()[0].html, /Van 2 is now on sale/)
  assert.match(mail()[0].html, /still needs 4 guests to run/)

  // Owner goes back to 1 van (seats = the 11 sold): the sync doesn't override that.
  Object.assign(fri(), { van_count: 1, van2_state: 'open', capacity: 11 })
  bokun.push(bk(3, FRI, 1))
  await run()
  assert.equal(fri().van_count, 1, 'Van 2 opened only once per night')
  // More OTA guests than seats → one alert, not one per run.
  const over = db.tables.ops_activity.filter((a) => a.kind === 'over_capacity')
  assert.equal(over.length, 1)
  assert.match(over[0].summary, /12 guests for 11 seats/)
  bokun.push(bk(4, FRI, 4))
  await run()
  assert.equal(db.tables.ops_activity.filter((a) => a.kind === 'over_capacity').length, 1)
})

test('live: Van 2 is not opened when the owner closed it or chose one bigger van', async () => {
  Object.assign(fri(), { van_count: 1, capacity: 12, van2_state: 'closed' })
  bokun = [bk(1, FRI, 6), bk(2, FRI, 6)]
  await run()
  assert.deepEqual([fri().van_count, fri().capacity], [1, 12])
})

// ── 7 PM advice ───────────────────────────────────────────────────────
const parties = (...q: number[]) => q.map((quantity, i) => ({ id: `p${i}`, table: 'bookings' as const, quantity, createdAt: `2027-01-0${i + 1}` }))
const advise = (vans: number, state: 'open' | 'running' | 'closed', q: number[], big = 0) => vanAdvice(vanStatus(splitVans(parties(...q), vanSeats(vans, big)), vanSeats(vans, big), state))

test('7 PM advice: Van 2 needs 4; 11–12 with Van 2 short → one bigger van; 13+ → owner’s call; under 5 → owner’s call', () => {
  assert.equal(advise(1, 'open', [2, 1]).kind, 'under_min')
  assert.equal(advise(1, 'open', [4, 4]).kind, 'run')
  assert.equal(advise(2, 'open', [4, 4, 2, 4]).kind, 'run', 'Van 2 has 4')
  assert.equal(advise(2, 'open', [5, 5, 2]).kind, 'bigger_vans', '12 guests, Van 2 has 2')
  assert.equal(advise(2, 'open', [5, 5, 1]).kind, 'bigger_vans', '11 guests')
  assert.equal(advise(2, 'open', [5, 5, 3]).kind, 'owner_call', '13 guests, Van 2 has 3')
  assert.equal(advise(1, 'closed', [5, 5, 2], 1).kind, 'run', 'already one bigger van')
})

test('owner taps "Run with one bigger van": 1 van, 12 seats, Van 2 closed; refused over 12', async () => {
  Object.assign(fri(), { van_count: 2, capacity: 20, van2_state: 'open', host_assigned: 'Ice' })
  db.insertRow('bookings', { id: 'w1', event_date: FRI, night_slug: 'tgif', status: 'confirmed', quantity: 10, created_at: '2027-02-01T00:00:00Z' })
  db.insertRow('bookings', { id: 'w2', event_date: FRI, night_slug: 'tgif', status: 'confirmed', quantity: 2, created_at: '2027-02-02T00:00:00Z' })
  const post = async (body: object) => {
    const res: Response = await vansRoute.POST(new NextRequest('http://localhost/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), { params: { eventId: 'n-fri' } })
    return { status: res.status, json: await res.json() }
  }
  const get = async () => (await vansRoute.GET(new NextRequest('http://localhost/x'), { params: { eventId: 'n-fri' } })).json()
  assert.equal((await get()).advice.kind, 'bigger_vans')
  assert.equal((await post({ action: 'bigger_van' })).status, 200)
  assert.deepEqual([fri().van_count, fri().big_vans, fri().capacity, fri().van2_state], [1, 1, 12, 'closed'])
  const after = await get()
  assert.deepEqual([after.status.vans[0].guests, after.status.vans[0].seats, after.split.over.length, after.advice.kind], [12, 12, 0, 'run'])
  db.insertRow('bookings', { id: 'w3', event_date: FRI, night_slug: 'tgif', status: 'confirmed', quantity: 1, created_at: '2027-02-03T00:00:00Z' })
  assert.equal((await post({ action: 'bigger_van' })).status, 409)
})

test('live: a run that runs out of time stops cleanly and the next run carries on', async () => {
  bokun = [bk(1, FRI, 2), bk(3, SAT, 2)]
  const first = await runBokunSync(db as any, 'schedule', new Date(NOW.getTime() + 60_000), { changes: -1, nights: -1 })
  assert.deepEqual([first.ok, first.unfinished], [true, true])
  assert.equal(db.tables.ota_bookings?.length ?? 0, 0, 'no time: nothing started')
  assert.match(db.tables.bokun_sync_runs.at(-1).error, /continues on the next run/)
  assert.ok(db.tables.bokun_sync_runs.at(-1).finished_at, 'the run is still recorded as finished')
  const next = await run()
  assert.deepEqual([next.unfinished, db.tables.ota_bookings.length], [false, 2])
})

test('a special night (NYE) on the date wins: OTA guests go there, no second night is created', async () => {
  const NYE = '2027-12-31'
  db.insertRow('event_dates', { id: 'n-nye', product_id: 'p-bcc', event_date: NYE, night_slug: 'nye-crawl', night_name: 'NYE CRAWL', is_open: true, capacity: 10, van_count: 1 })
  bokun = [bk(9, NYE, 3)]
  await run()
  assert.deepEqual([ota('TA9').event_date, ota('TA9').night_slug], [NYE, 'nye-crawl'])
  assert.equal(db.tables.event_dates.filter((e) => e.event_date === NYE).length, 1)
})
