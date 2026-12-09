// Change booking panel (ops Phase 4): one panel, four options, for website
// and OTA bookings. Same-day rule locks refunds from 7 PM on the night.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { FakeDb } from './helpers/fakeDb.ts'

delete process.env.VERCEL_ENV
process.env.RESEND_FROM = 'test@example.test'
process.env.ADMIN_NOTIFY_EMAIL = 'owner@example.test'
globalThis.fetch = (async () => { throw new Error('network is blocked in this test') }) as typeof fetch

const route = await import('../app/api/admin/change-booking/[table]/[id]/route.ts')
const { refundLocked, otaProposalMessage } = await import('../lib/changeBooking.ts')
const { buildMissionControl } = await import('../lib/missionControl.ts')

const future = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)
let db: FakeDb
let night: any
let other: any
beforeEach(() => {
  db = new FakeDb()
  Object.assign(globalThis as any, { __db: db, __mail: { sent: [], next: [] }, __stripe: { sessions: [], refunds: [] }, __admin: undefined })
  db.insertRow('products', { id: 'p-bcc', slug: 'bangkok-club-crawl', name: 'Bangkok Club Crawl', status: 'active', default_price: 1200, default_start_time: '21:30:00', visible_bcc: true })
  night = db.insertRow('event_dates', { id: '44444444-4444-4444-8444-444444444444', product_id: 'p-bcc', event_date: future(3), night_slug: 'tgif', night_name: 'TGIF Bangkok', is_open: true, capacity: 10, van_count: 1, van2_state: 'open', operation_verdict: 'Pending', price_override: null, start_time_override: null })
  other = db.insertRow('event_dates', { id: '55555555-5555-4555-8555-555555555555', product_id: 'p-bcc', event_date: future(10), night_slug: 'saturday-signature', night_name: 'Signature Night', is_open: true, capacity: 10, van_count: 1, van2_state: 'open', operation_verdict: 'Pending', price_override: null, start_time_override: null })
  db.insertRow('bookings', { id: 'w1', event_id: night.id, event_date: night.event_date, night_slug: 'tgif', night_name: 'TGIF Bangkok', status: 'confirmed', quantity: 2, guest_name: 'Ann Two', guest_email: 'ann@example.test', total_paid: 2400, stripe_payment_id: 'pi_w1', created_at: '2026-11-02T00:00:00Z' })
  db.insertRow('ota_bookings', { id: 'o1', event_date: night.event_date, night_slug: 'tgif', guest_name: 'Emma W', source: 'airbnb', quantity: 2, total_paid: 2600, booking_ref: 'TA8K2Q', created_at: '2026-11-04T00:00:00Z' })
})
async function call(method: string, table: string, id: string, body?: object) {
  const res: Response = await (route as any)[method](new NextRequest('http://x/y', { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), { params: { table, id } })
  return { status: res.status, json: await res.json().catch(() => null) }
}

test('same-day rule: refunds lock at 7 PM Bangkok on the night and after it', () => {
  const day = '2026-12-16'
  assert.equal(refundLocked(day, new Date('2026-12-16T11:59:00Z')), false, '6:59 PM')
  assert.equal(refundLocked(day, new Date('2026-12-16T12:00:00Z')), true, '7:00 PM')
  assert.equal(refundLocked(day, new Date('2026-12-15T15:00:00Z')), false, 'day before')
  assert.equal(refundLocked(day, new Date('2026-12-17T02:00:00Z')), true, 'after the night')
})

test('panel data: website and OTA, with nights to move to; owner only', async () => {
  const w = await call('GET', 'bookings', 'w1')
  assert.equal(w.status, 200)
  assert.deepEqual([w.json.booking.sourceLabel, w.json.booking.hasCard, w.json.canCredit, w.json.refundLocked], ['Website', true, true, false])
  assert.ok(w.json.dates.some((x: any) => x.eventId === other.id), 'running nights with room')
  const o = await call('GET', 'ota_bookings', 'o1')
  assert.deepEqual([o.json.booking.sourceLabel, o.json.booking.code, o.json.canCredit], ['Airbnb', 'TA8K2Q', false])
  assert.equal((await call('GET', 'nope', 'o1')).status, 400)
  ;(globalThis as any).__admin = { userId: 'h', role: 'staff', email: null, displayName: 'Ice' }
  assert.equal((await call('GET', 'bookings', 'w1')).status, 403)
})

test('1. refund: website → Stripe + email; OTA → refund owed on the platform until marked done (Mission Control)', async () => {
  const w = await call('POST', 'bookings', 'w1', { action: 'refund' })
  assert.equal(w.status, 200, JSON.stringify(w.json))
  assert.deepEqual((globalThis as any).__stripe.refunds, [{ payment_intent: 'pi_w1' }])
  const wb = db.tables.bookings.find((b) => b.id === 'w1')
  assert.deepEqual([wb.status, wb.booking_status], ['cancelled', 'refunded'])

  const o = await call('POST', 'ota_bookings', 'o1', { action: 'refund' })
  assert.equal(o.status, 200)
  assert.match(o.json.todo, /Refund Emma W on Airbnb/)
  const ob = db.tables.ota_bookings.find((b) => b.id === 'o1')
  assert.equal(ob.booking_status, 'didnt_happen_refund_owed')
  let mc = await buildMissionControl(db as any)
  const item = mc.todo.find((t) => t.id === 'ota-refund-o1')!
  assert.deepEqual([item.title, item.href], ['Refund Emma W on Airbnb', '/dashboard/booking/ota_bookings/o1'])
  assert.equal((await call('POST', 'ota_bookings', 'o1', { action: 'refund' })).status, 409, 'not twice')
  assert.equal((await call('POST', 'ota_bookings', 'o1', { action: 'refund_done' })).status, 200)
  assert.equal(ob.booking_status, 'refunded')
  mc = await buildMissionControl(db as any)
  assert.ok(!mc.todo.some((t) => t.id === 'ota-refund-o1'), 'cleared once done')
})

test('same-day rule blocks the refund unless the owner overrides; moves are still allowed', async () => {
  night.event_date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(Date.now() - 86400_000))
  db.tables.ota_bookings[0].event_date = night.event_date
  const r = await call('POST', 'ota_bookings', 'o1', { action: 'refund' })
  assert.equal(r.status, 409)
  assert.match(r.json.error, /non-refundable/)
  assert.equal((await call('POST', 'ota_bookings', 'o1', { action: 'refund', override: true })).status, 200)
})

test('2. move now: OTA moves to the real night, keeps its first date, and Bókun sync leaves it alone', async () => {
  const r = await call('POST', 'ota_bookings', 'o1', { action: 'move', targetEventId: other.id })
  assert.equal(r.status, 200, JSON.stringify(r.json))
  assert.match(r.json.platformTodo, /Airbnb/)
  const ob = db.tables.ota_bookings[0]
  assert.deepEqual([ob.event_date, ob.night_slug, ob.booking_status, ob.booked_for_date], [other.event_date, 'saturday-signature', 'rescheduled', night.event_date])
  assert.match(ob.notes, /Moved from .* by Guide/)

  // Full night: refused unless forced.
  db.insertRow('bookings', { id: 'big', event_id: night.id, event_date: night.event_date, night_slug: 'tgif', night_name: 'TGIF Bangkok', status: 'confirmed', quantity: 8, guest_name: 'Big', total_paid: 9600, created_at: '2026-11-05T00:00:00Z' })
  const full = await call('POST', 'ota_bookings', 'o1', { action: 'move', targetEventId: night.id })
  assert.equal(full.status, 409)
  assert.equal(full.json.overCapacity, true)
  assert.equal((await call('POST', 'ota_bookings', 'o1', { action: 'move', targetEventId: night.id, force: true })).status, 200)

  // Website: moved and emailed.
  const w = await call('POST', 'bookings', 'w1', { action: 'move', targetEventId: other.id })
  assert.equal(w.status, 200, JSON.stringify(w.json))
  assert.equal(db.tables.bookings.find((b) => b.id === 'w1').event_id, other.id)
  assert.equal(w.json.email, 'sent')
})

test('move to a Friday/Saturday with no night yet creates it OFF', async () => {
  let fri = future(14)
  while (new Date(fri + 'T00:00:00Z').getUTCDay() !== 5) fri = new Date(Date.parse(fri) + 864e5).toISOString().slice(0, 10)
  const r = await call('POST', 'ota_bookings', 'o1', { action: 'move', targetDate: fri })
  assert.equal(r.status, 200, JSON.stringify(r.json))
  const created = db.tables.event_dates.find((e) => e.event_date === fri)
  assert.deepEqual([created.night_slug, created.is_open], ['tgif', false])
})

test('3. propose: website gets the choice link by email; OTA gets a message to paste, nothing moves', async () => {
  const w = await call('POST', 'bookings', 'w1', { action: 'propose', targetEventId: other.id, message: 'Sorry!' })
  assert.equal(w.status, 200, JSON.stringify(w.json))
  assert.equal(db.tables.booking_options[0].proposed_event_id, other.id)
  assert.match(w.json.link, /\/my-booking\//)

  const o = await call('POST', 'ota_bookings', 'o1', { action: 'propose', targetEventId: other.id })
  assert.equal(o.status, 200)
  assert.equal(o.json.platform, 'Airbnb')
  assert.match(o.json.platformMessage, /^Hi Emma!.*\n\nCan we move you both to .*Signature Night/s)
  assert.equal(db.tables.ota_bookings[0].event_date, night.event_date, 'not moved')
  assert.match(otaProposalMessage({ guestName: 'Al', quantity: 4, fromDate: '2026-12-16', toDate: '2026-12-19', toNight: 'Signature Night' }), /your group/)
})

test('4. credit: website only — booking cancelled, credit for 12 months, guest emailed', async () => {
  assert.equal((await call('POST', 'ota_bookings', 'o1', { action: 'credit' })).status, 409, 'not for OTA')
  const r = await call('POST', 'bookings', 'w1', { action: 'credit' })
  assert.equal(r.status, 200, JSON.stringify(r.json))
  assert.deepEqual([r.json.amount, r.json.email], [2400, 'sent'])
  const wb = db.tables.bookings.find((b) => b.id === 'w1')
  assert.equal(wb.status, 'cancelled')
  assert.equal((globalThis as any).__stripe.refunds.length, 0, 'no refund')
  const c = db.tables.guest_credits[0]
  assert.deepEqual([c.amount, c.source_booking_id, c.guest_id], [2400, 'w1', wb.guest_id])
  assert.ok(db.tables.guest_activity.some((a) => a.kind === 'credited'))
  assert.match((globalThis as any).__mail.sent.at(-1).subject, /Your credit for TGIF Bangkok is ready/)
  assert.equal((await call('POST', 'bookings', 'w1', { action: 'credit' })).status, 409, 'only once')
})

// Owner's calendar (9 Dec 2026): today, full nights, OFF nights and recent
// past nights are all offered (the guest's own choices still hide them).
test('owner calendar: offers today, full, OFF and past nights with seats left; a full night can be forced', async () => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
  const ago = new Date(Date.parse(today + 'T00:00:00Z') - 4 * 864e5).toISOString().slice(0, 10)
  const base = { product_id: 'p-bcc', van_count: 1, van2_state: 'open', operation_verdict: 'Pending', price_override: null, start_time_override: null }
  db.insertRow('event_dates', { ...base, id: '66666666-6666-4666-8666-666666666666', event_date: today, night_slug: 'tonight', night_name: 'Tonight Night', is_open: true, capacity: 2 })
  db.insertRow('bookings', { id: 'w-full', event_id: '66666666-6666-4666-8666-666666666666', event_date: today, night_slug: 'tonight', night_name: 'Tonight Night', status: 'confirmed', quantity: 1, guest_name: 'X', total_paid: 1200, created_at: '2026-11-02T00:00:00Z' })
  db.insertRow('event_dates', { ...base, id: '77777777-7777-4777-8777-777777777777', event_date: ago, night_slug: 'past', night_name: 'Past Night', is_open: false, capacity: 10 })
  const { json } = await call('GET', 'ota_bookings', 'o1')
  const by = Object.fromEntries(json.dates.filter((x: any) => x.eventId).map((x: any) => [x.nightName, x]))
  assert.equal(by['Tonight Night'].full, true)
  assert.equal(by['Tonight Night'].seatsLeft, 1)
  assert.equal(by['Past Night'].past, true)
  assert.equal(by['Past Night'].on, false)
  assert.equal(by['TGIF Bangkok'], undefined, 'the night they are on is not offered')
  assert.equal(json.today, today)

  assert.equal((await call('POST', 'ota_bookings', 'o1', { action: 'move', targetEventId: '66666666-6666-4666-8666-666666666666' })).status, 409)
  const ok = await call('POST', 'ota_bookings', 'o1', { action: 'move', targetEventId: '66666666-6666-4666-8666-666666666666', force: true })
  assert.equal(ok.status, 200)
  assert.equal(ok.json.eventDate, today)
})
