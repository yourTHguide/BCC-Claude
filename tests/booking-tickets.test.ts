import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { FakeDb } from './helpers/fakeDb.ts'

const route = await import('../app/api/admin/booking-tickets/route.ts')
const post = (body: object) => route.POST(new NextRequest('http://x', { method: 'POST', body: JSON.stringify(body) }))

test('owner changes guests on a website booking; paid amount untouched; noted; hosts refused', async () => {
  const db = new FakeDb()
  Object.assign(globalThis as any, { __db: db, __admin: { userId: 'o', role: 'owner', email: 'o@example.test', displayName: 'Guide' } })
  db.insertRow('bookings', { id: 'b1', quantity: 1, total_paid: 1200, status: 'confirmed', notes: null })
  const r: Response = await post({ bookingId: 'b1', quantity: 2, reason: '+1 friend, paid cash' })
  assert.equal(r.status, 200)
  const b = db.tables.bookings[0]
  assert.deepEqual([b.quantity, b.total_paid], [2, 1200])
  assert.match(b.notes, /Guests changed 1 → 2 by Guide — \+1 friend, paid cash/)
  assert.equal((await post({ bookingId: 'b1', quantity: 0 })).status, 400)
  ;(globalThis as any).__admin = { userId: 'h', role: 'staff', email: 'h@example.test', displayName: 'Ice' }
  assert.equal((await post({ bookingId: 'b1', quantity: 3 })).status, 403)
})
