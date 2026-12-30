// Guests page: every booking of a night with one next step. Website guests
// need the meet-up email; OTA guests check in online, then get the group link.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { FakeDb } from './helpers/fakeDb.ts'

delete process.env.VERCEL_ENV
delete process.env.BOKUN_ACCESS_KEY
process.env.RESEND_FROM = 'test@example.test'
globalThis.fetch = (async () => { throw new Error('network is blocked in this test') }) as typeof fetch
const api = await import('../app/api/admin/guests/route.ts')
const joins = await import('../app/api/admin/night-joins/route.ts')
const guest = await import('../app/api/night/route.ts')
const joined = await import('../app/api/night/joined/route.ts')
const mail = await import('../app/api/send-confirmed-meetup/route.ts')
const { bangkokToday } = await import('../lib/nightJoin.ts')

const add = (n: number) => { let d = new Date(Date.parse(bangkokToday()) + n * 864e5); if (d.getUTCDay() === 1) d = new Date(+d + 864e5); return d.toISOString().slice(0, 10) }
const date = add(2)
let db: FakeDb, night: any
beforeEach(() => {
  db = new FakeDb()
  Object.assign(globalThis as any, { __db: db, __mail: { sent: [], next: [] }, __admin: { userId: 'o', role: 'owner', email: 'o@example.test', displayName: 'Guide' } })
  db.insertRow('products', { id: 'p', slug: 'bangkok-club-crawl' })
  night = db.insertRow('event_dates', { id: 'e', product_id: 'p', event_date: date, night_slug: 'nye', night_name: 'NYE CRAWL', is_open: true, operation_verdict: 'Operation Confirmed', whatsapp_group_link: 'https://chat.whatsapp.com/abc', meet_up_location: 'Iron Balls', capacity: 50 })
  const b = { event_date: date, night_slug: 'nye', attendance_status: 'expected', arrived_count: null, meetup_sent_at: null, booking_status: null }
  db.insertRow('bookings', { ...b, id: 'web', event_id: 'e', guest_name: 'Web Guest', guest_email: 'web@example.test', guest_whatsapp: '+66811111111', quantity: 2, status: 'confirmed', is_test: false })
  db.insertRow('bookings', { ...b, id: 'gone', event_id: 'e', guest_name: 'Web Cancelled', guest_email: 'x@example.test', quantity: 1, status: 'cancelled', is_test: false })
  db.insertRow('ota_bookings', { ...b, id: 'air', guest_name: 'Air Bee', source: 'airbnb', quantity: 1, booking_ref: 'A1' })
  db.insertRow('ota_bookings', { ...b, id: 'via', guest_name: 'Vi Ator', source: 'viator', quantity: 3, booking_ref: 'V1' })
  db.insertRow('ota_bookings', { ...b, id: 'ref', guest_name: 'Re Funded', source: 'airbnb', quantity: 4, booking_ref: 'R1', booking_status: 'refunded' })
  db.insertRow('bokun_bookings', { bokun_booking_id: 'bk1', platform_code: 'V1', bokun_code: 'BV1', phone: '+66822222222', email: null })
})
const get = async (q = `?date=${date}`) => { const r: Response = await api.GET(new NextRequest(`http://x/api/admin/guests${q}`)); return { status: r.status, json: await r.json() } }
const row = async (id: string) => (await get()).json.rows.find((r: any) => r.id === id)
const checkin = async (name: string, phone: string) => { const r: Response = await guest.POST(new NextRequest('http://x', { method: 'POST', body: JSON.stringify({ name, code: '+44', phone, date }) })); return { state: (await r.json()).state, cookie: /bcc_night=([^;]+)/.exec(r.headers.get('set-cookie') ?? '')![1] } }

test('every booking is listed once with the right next step; cancelled ones are not', async () => {
  const { json } = await get()
  assert.deepEqual(json.rows.map((r: any) => [r.id, r.step]), [['web', 'email'], ['air', 'remind'], ['via', 'remind']])
  assert.deepEqual(json.counts, { bookings: 3, guests: 6, arrived: 0 })
  const air = await row('air'), via = await row('via')
  assert.equal(air.remind.url, null, 'Airbnb hides the number: copy the message instead')
  assert.match(air.remind.text, /Hi Air!.*NYE CRAWL on .*bkkclubcrawl\.com\/night/s)
  assert.ok(!/tonight/.test(air.remind.text))
  assert.match(decodeURIComponent(via.remind.url), /wa\.me\/66822222222/)
})

test('website guest: the email is all they need, and it never says tonight before the day', async () => {
  const r: Response = await mail.POST(new NextRequest('http://x', { method: 'POST', body: JSON.stringify({ eventId: 'e', mode: 'guests', guests: [{ table: 'bookings', id: 'web' }] }) }))
  assert.equal(r.status, 200)
  const m = (globalThis as any).__mail.sent[0]
  assert.match(m.subject, /^You’re confirmed for /); assert.ok(!/tonight/i.test(m.subject + m.html), 'no "tonight"')
  assert.match(m.html, /Iron Balls/); assert.match(m.html, /chat\.whatsapp\.com\/abc/)
  assert.equal((await row('web')).step, 'done')
  night.event_date = bangkokToday(); db.tables.bookings[0].event_date = bangkokToday()
  await mail.POST(new NextRequest('http://x', { method: 'POST', body: JSON.stringify({ eventId: 'e', mode: 'guests', guests: [{ table: 'bookings', id: 'web' }] }) }))
  assert.match((globalThis as any).__mail.sent[1].subject, /^Tonight is confirmed/)
})

test('OTA guest: checks in → send link → done; tapping Join also counts', async () => {
  await checkin('Air Bee', '7700900001')
  let a = await row('air')
  assert.deepEqual([a.step, a.people.length, a.phone], ['send', 1, '+447700900001'])
  await joins.POST(new NextRequest('http://x', { method: 'POST', body: JSON.stringify({ id: a.people[0].id, action: 'sent' }) }))
  assert.equal((await row('air')).step, 'done')
  const v = await checkin('Vi Ator', '7700900002')
  assert.equal(v.state, 'join')
  await joined.POST(new NextRequest('http://x', { method: 'POST', headers: { cookie: `bcc_night=${v.cookie}` }, body: JSON.stringify({ date }) }))
  const via = await row('via')
  assert.ok(via.people[0].joinedAt); assert.equal(via.step, 'done', 'no need to send it by hand')
})

test('friend matched by hand sits under the booking; unknown, extra and cancelled guests have their own places', async () => {
  await checkin('Vi Ator', '7700900002'); await checkin('Some Friend', '7700900003'); await checkin('No Booking', '7700900004'); await checkin('Air Bee', '7700900005')
  let j = (await get()).json
  assert.deepEqual(j.unknown.map((p: any) => p.name), ['Some Friend', 'No Booking'])
  const act = (id: string, body: object) => joins.POST(new NextRequest('http://x', { method: 'POST', body: JSON.stringify({ id, ...body }) }))
  await act(j.unknown[0].id, { action: 'match', kind: 'ota_bookings', bookingId: 'via', name: 'Vi Ator' })
  await act(j.unknown[1].id, { action: 'match', kind: 'owner' })
  db.tables.ota_bookings.find((o) => o.id === 'air')!.booking_status = 'refunded'
  j = (await get()).json
  assert.deepEqual(j.rows.find((r: any) => r.id === 'via').people.map((p: any) => p.name), ['Vi Ator', 'Some Friend'])
  assert.deepEqual([j.unknown.length, j.extra.map((p: any) => p.name), j.cancelled.map((p: any) => p.name)], [0, ['No Booking'], ['Air Bee']])
  assert.ok(!j.rows.some((r: any) => r.id === 'air'))
})

test('matched straight to Bókun before import still lands on its booking', async () => {
  db.insertRow('night_joins', { name: 'Vi A', phone: '+447700900009', event_date: date, device_hash: 'z', status: 'matched', match_kind: 'bokun', booking_id: null, bokun_booking_id: 'bk1', matched_name: 'Vi Ator' })
  assert.equal((await row('via')).people.length, 1)
})

test('no night, bad date, and hosts are kept out', async () => {
  assert.equal((await get(`?date=${add(20)}`)).json.night, null)
  assert.equal((await get('?date=nope')).status, 400)
  ;(globalThis as any).__admin = { userId: 'h', role: 'staff', email: null, displayName: 'Ice' }
  assert.equal((await get()).status, 403)
})
