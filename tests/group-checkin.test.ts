// Group check-in: "2 of 3 here", QR scan with how many, people totals,
// next-morning no-shows only on nights where check-in was used.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { FakeDb } from './helpers/fakeDb.ts'

const att = await import('../app/api/update-attendance/route.ts')
const scan = await import('../app/api/admin/checkin/[token]/route.ts')
const { peopleHere, markNoShows } = await import('../lib/arrivals.ts')
const { loadDoorGuests } = await import('../lib/doorList.ts')

let db: FakeDb
beforeEach(() => {
  db = new FakeDb()
  Object.assign(globalThis as any, { __db: db, __admin: { userId: 'h', role: 'staff', email: 'h@example.test', displayName: 'Ice' } })
  db.insertRow('products', { id: 'p', slug: 'bangkok-club-crawl', name: 'Bangkok Club Crawl' })
  db.insertRow('bookings', { id: 'b3', product_id: 'p', event_date: '2026-12-05', night_slug: 'tgif', night_name: 'TGIF', guest_name: 'Sarah', quantity: 3, status: 'confirmed', attendance_status: 'expected', ticket_token: 'tok3' })
  db.insertRow('ota_bookings', { id: 'o2', event_date: '2026-12-05', night_slug: 'tgif', guest_name: 'Dee', quantity: 2, attendance_status: 'expected', source: 'airbnb' })
})
const post = (h: any, body: object, ctx?: any) => h.POST(new NextRequest('http://x', { method: 'POST', body: JSON.stringify(body) }), ctx)

test('people here: older rows count the whole booking; new rows count who came', () => {
  assert.equal(peopleHere({ attendance_status: 'checked_in', quantity: 3 }), 3)
  assert.equal(peopleHere({ attendance_status: 'checked_in', arrived_count: 2, quantity: 3 }), 2)
  assert.equal(peopleHere({ attendance_status: 'expected', quantity: 3 }), 0)
})

test('door list: just some, then +1; all here; totals in people', async () => {
  assert.equal((await post(att, { table: 'bookings', id: 'b3', status: 'checked_in', arrived: 2 })).status, 200)
  let b = db.tables.bookings[0]
  assert.deepEqual([b.attendance_status, b.arrived_count], ['checked_in', 2])
  await post(att, { table: 'bookings', id: 'b3', status: 'checked_in', arrived: 3 })
  assert.equal(db.tables.bookings[0].arrived_count, 3)
  await post(att, { table: 'ota_bookings', id: 'o2', status: 'checked_in' })
  assert.equal(db.tables.ota_bookings[0].arrived_count, 2, 'All here = everyone')
  await post(att, { table: 'bookings', id: 'b3', status: 'checked_in', arrived: 1 })
  const { guests } = await loadDoorGuests(db, '2026-12-05', 'tgif')
  assert.equal(guests.reduce((s, g) => s + g.arrived, 0), 3)
  // Back to 0 = not checked in.
  await post(att, { table: 'bookings', id: 'b3', status: 'checked_in', arrived: 0 })
  b = db.tables.bookings[0]
  assert.deepEqual([b.attendance_status, b.arrived_count], ['expected', 0])
})

test('QR scan: how many are here, then +1 later; repeat scan reports already in', async () => {
  const ctx = { params: { token: 'tok3' } }
  let r: Response = await post(scan, { arrived: 2 }, ctx)
  let j = await r.json()
  assert.deepEqual([r.status, j.booking.arrivedCount, j.alreadyCheckedIn], [200, 2, false])
  r = await post(scan, { arrived: 3 }, ctx); j = await r.json()
  assert.equal(j.booking.arrivedCount, 3)
  r = await post(scan, {}, ctx); j = await r.json()
  assert.equal(j.alreadyCheckedIn, true, 'scanning a full group again')
  const g: Response = await scan.GET(new NextRequest('http://x'), ctx)
  assert.equal((await g.json()).booking.arrivedCount, 3)
})

test('next morning: nobody-checked-in bookings become no-show only where check-in was used', async () => {
  await post(att, { table: 'bookings', id: 'b3', status: 'checked_in', arrived: 2 })
  db.insertRow('bookings', { id: 'other', event_date: '2026-12-05', night_slug: 'saturday', guest_name: 'X', quantity: 1, status: 'confirmed', attendance_status: 'expected' })
  const r = await markNoShows(db, new Date('2026-12-06T02:00:00Z'))
  assert.equal(r.date, '2026-12-05')
  assert.equal(db.tables.ota_bookings[0].attendance_status, 'no_show', 'Dee never checked in on a night where check-in was used')
  assert.equal(db.tables.bookings.find((b) => b.id === 'b3')!.attendance_status, 'checked_in', '2 of 3 stays')
  assert.equal(db.tables.bookings.find((b) => b.id === 'other')!.attendance_status, 'expected', 'night without check-in left alone')
})

test('door list leaves out bookings cancelled and refunded (e.g. in Bókun)', async () => {
  db.insertRow('ota_bookings', { id: 'o3', event_date: '2026-12-05', night_slug: 'tgif', guest_name: 'Gone', quantity: 6, attendance_status: 'expected', source: 'airbnb', booking_status: 'refunded' })
  db.insertRow('ota_bookings', { id: 'o4', event_date: '2026-12-05', night_slug: 'tgif', guest_name: 'Owed', quantity: 1, attendance_status: 'expected', source: 'viator', booking_status: 'didnt_happen_refund_owed' })
  const { guests } = await loadDoorGuests(db, '2026-12-05', 'tgif')
  assert.deepEqual(guests.map((g) => g.name).sort(), ['Dee', 'Sarah'])
})
