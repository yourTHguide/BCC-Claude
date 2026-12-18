import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contactFor, attachContacts } from '../lib/guestContact'
import { FakeDb } from './helpers/fakeDb'

test('check-in details win over the booking and Bókun', () => {
  const c = contactFor({ phone: '+661', email: 'a@x.com', bokunPhone: '+662', checkin: { at: '2026-12-01', name: 'A', email: 'new@x.com', phone: '+669' } })
  assert.equal(c.whatsapp, '+669'); assert.equal(c.email, 'new@x.com'); assert.ok(c.checkin)
})

test('falls back to the booking, then Bókun', () => {
  assert.deepEqual(contactFor({ phone: ' ', email: 'a@x.com', bokunPhone: '+662' }), { whatsapp: '+662', email: 'a@x.com', checkin: null })
  assert.deepEqual(contactFor({ email: null, bokunEmail: 'k@x.com' }), { whatsapp: null, email: 'k@x.com', checkin: null })
})

test('attaches check-ins for website, OTA and Bókun-matched guests', async () => {
  const db = new FakeDb()
  db.tables.night_joins = [
    { status: 'matched', match_kind: 'bookings', booking_id: 'w1', name: 'Ann', email: 'ann@new.com', phone: '+66811', created_at: '2026-12-10T10:00:00Z', updated_at: '2026-12-10T10:00:00Z' },
    { status: 'pending', match_kind: 'ota_bookings', booking_id: 'o1', name: 'X', email: null, phone: '+1', created_at: '2026-12-11T10:00:00Z', updated_at: '2026-12-11T10:00:00Z' },
    { status: 'matched', match_kind: 'bokun', booking_id: null, bokun_booking_id: 'B9', name: 'Bo', email: 'bo@x.com', phone: '+4477', created_at: '2026-12-12T10:00:00Z', updated_at: '2026-12-12T10:00:00Z' },
  ]
  db.tables.bokun_bookings = [{ bokun_booking_id: 'B9', platform_code: 'GYG123', bokun_code: 'GYG-1', phone: '+4400', email: null }]
  const web = [{ id: 'w1', guest_email: 'ann@old.com', guest_phone: '+660' }, { id: 'w2', guest_email: 'z@x.com', guest_phone: '+6699' }]
  const ota = [{ id: 'o1', guest_email: null, booking_ref: 'gyg123' }, { id: 'o2', guest_email: 'c@x.com', booking_ref: null }]
  await attachContacts(db as any, web, ota)
  const w: any[] = web, o: any[] = ota
  assert.equal(w[0].contact.email, 'ann@new.com'); assert.equal(w[0].contact.whatsapp, '+66811'); assert.ok(w[0].contact.checkin)
  assert.deepEqual(w[1].contact, { whatsapp: '+6699', email: 'z@x.com', checkin: null })
  assert.equal(o[0].contact.whatsapp, '+4477'); assert.equal(o[0].contact.email, 'bo@x.com'); assert.equal(o[0].contact.checkin.name, 'Bo')
  assert.deepEqual(o[1].contact, { whatsapp: null, email: 'c@x.com', checkin: null })
})
