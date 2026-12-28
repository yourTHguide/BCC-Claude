import test from 'node:test'
import assert from 'node:assert/strict'
import { FakeDb } from './helpers/fakeDb.ts'
import { classifyInstance, seatKey, seatsTaken } from '../lib/bookingAvailability.ts'

test('refunded and refund-owed OTA bookings free their seats; every other booking holds them', async () => {
  const db = new FakeDb() as any
  const night = { event_date: '2026-12-31', night_slug: 'nye-crawl' }
  const ota = (quantity: number, booking_status: string | null) => db.insertRow('ota_bookings', { ...night, quantity, booking_status })
  db.insertRow('bookings', { ...night, quantity: 5, status: 'confirmed' })
  db.insertRow('bookings', { ...night, quantity: 3, status: 'cancelled' })
  ota(37, null); ota(1, 'rescheduled'); ota(1, 'late_cancel_paid'); ota(6, 'refunded'); ota(1, 'didnt_happen_refund_owed')
  const taken = (await seatsTaken(db, [night])).get(seatKey(night))
  assert.equal(taken, 44)
  const facts = { eventDate: night.event_date, isOpen: true, capacity: 50, taken: taken!, productSlug: 'bangkok-club-crawl', productStatus: 'active', visible: true, startTime: '21:30:00', price: 2000 }
  assert.deepEqual(classifyInstance(facts, new Date('2026-12-28T15:00:00Z')), { state: 'bookable', remaining: 6 })
})
