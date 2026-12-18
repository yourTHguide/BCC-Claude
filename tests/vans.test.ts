// Phase 3D vans: splitting guests into vans, the van setting and van 2
// controls, the 7 PM / 8 PM reminders and the booking-page message.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { FakeDb } from './helpers/fakeDb.ts'

delete process.env.VERCEL_ENV
process.env.CHECKOUT_DYNAMIC_PRICING = 'true'
process.env.RESEND_FROM = 'test@example.test'
process.env.ADMIN_NOTIFY_EMAIL = 'owner@example.test'
process.env.OPS_CRON_SECRET = 'v'.repeat(32)
globalThis.fetch = (async () => { throw new Error('network is blocked in this test') }) as typeof fetch

const { splitVans, vanStatus, capacityFor, vanMessage, vanAdvice, vanSeats, biggerVansPlan } = await import('../lib/vans.ts')
const vans = await import('../app/api/admin/vans/[eventId]/route.ts')
const reminders = await import('../app/api/cron/van-reminders/route.ts')
const events = await import('../app/api/events/route.ts')
const checkout = await import('../app/api/create-checkout/route.ts')

const P = (id: string, quantity: number, createdAt: string) => ({ id, table: 'bookings' as const, quantity, createdAt })

test('split: booking order, groups never split, a group that does not fit van 1 goes to van 2', () => {
  const s = splitVans([P('a', 4, '1'), P('b', 5, '2'), P('c', 3, '3'), P('d', 1, '4'), P('e', 2, '5')], vanSeats(2))
  assert.deepEqual([s.vans[0].map((p) => p.id), s.guests[0]], [['a', 'b', 'd'], 10])
  assert.deepEqual([s.vans[1].map((p) => p.id), s.guests[1]], [['c', 'e'], 5])
  const one = splitVans([P('a', 8, '1'), P('b', 4, '2')], vanSeats(1))
  assert.deepEqual([one.guests[0], one.over.map((p) => p.id)], [8, ['b']])
  const st = vanStatus(s, vanSeats(2), 'open')
  assert.deepEqual([st.vans[0].ok, st.newest!.ok, st.needsDecision], [true, true, true], 'van 2 open with guests needs a decision')
  assert.equal(vanStatus(splitVans([P('a', 4, '1')], vanSeats(2)), vanSeats(2), 'open').vans[0].ok, false, 'van 1 needs 5')
})

test('capacity follows the van setting; closing van 2 keeps sold seats and stops sales', () => {
  assert.deepEqual([capacityFor(null, 0, 'open', 3), capacityFor(1, 0, 'open', 3), capacityFor(2, 0, 'open', 3), capacityFor(1, 0, 'open', 11)], [10, 10, 20, 11])
  assert.deepEqual([capacityFor(2, 0, 'closed', 13), capacityFor(2, 0, 'closed', 6)], [13, 10])
  assert.deepEqual([capacityFor(5, 0, 'open', 31), capacityFor(5, 0, 'closed', 31), capacityFor(3, 2, 'open', 0), capacityFor(1, 1, 'closed', 12)], [50, 40, 34, 12])
})

test('booking page message: seats only when 4 or fewer left; van 2 unlock; never x/10', () => {
  assert.equal(vanMessage(2, 'open', 20, 3), null)
  assert.equal(vanMessage(2, 'open', 20, 7), '🔥 Only 3 spots left in Van 1')
  assert.equal(vanMessage(2, 'open', 20, 10), '🚐 Van 1 is full! Book your spot in Van 2 — just need 4 more and it’s on')
  assert.equal(vanMessage(2, 'open', 20, 11), '🚐 Van 2 is filling up — 1 already in, just need 3 more and it’s on!')
  assert.equal(vanMessage(2, 'open', 20, 13), '🚐 Van 2 is filling up — 3 already in, just need 1 more and it’s on!')
  assert.equal(vanMessage(2, 'running', 20, 14), 'Van 2 is rolling! 🎉')
  assert.equal(vanMessage(2, 'open', 20, 17), 'Van 2 is rolling! 🎉 Only 3 spots left')
  assert.equal(vanMessage(null, 'open', 10, 8), '🔥 Only 2 spots left')
  assert.equal(vanMessage(1, 'open', 10, 2), null)
})

// ── Routes ──────────────────────────────────────────────────────────────
let db: FakeDb
let night: any
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
const future = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10)
beforeEach(() => {
  db = new FakeDb()
  Object.assign(globalThis as any, { __db: db, __mail: { sent: [], next: [] }, __stripe: { sessions: [] }, __admin: undefined })
  db.insertRow('products', { id: 'p-bcc', slug: 'bangkok-club-crawl', name: 'Bangkok Club Crawl', status: 'active', default_price: 1200, default_start_time: '21:30:00', visible_bcc: true, visible_bnt: false, early_bird_price: null, early_bird_cutoff_hours: null })
  night = db.insertRow('event_dates', { id: '33333333-3333-4333-8333-333333333333', product_id: 'p-bcc', event_date: future, night_slug: 'tgif', night_name: 'TGIF Bangkok', is_open: true, capacity: 12, van_count: null, van2_state: 'open', price_override: null, start_time_override: null, operation_verdict: 'Pending', host_assigned: 'Ice' })
})
const ctx = { params: { eventId: '33333333-3333-4333-8333-333333333333' } }
async function call(handler: any, url: string, method = 'GET', body?: object, c?: any, headers: Record<string, string> = {}) {
  const res: Response = await handler(new NextRequest(url, { method, headers: { 'content-type': 'application/json', host: 'www.bkkclubcrawl.com', ...headers }, body: body ? JSON.stringify(body) : undefined }), c)
  return { status: res.status, json: await res.json().catch(() => null) }
}
const book = (qty: number, at: string, name = 'G') => db.insertRow('bookings', { event_date: night.event_date, night_slug: 'tgif', status: 'confirmed', quantity: qty, guest_name: name, created_at: at })

test('owner sets 2 vans → 20 seats; guests can buy past 12; Close van 2 stops sales, Run van 2 confirms', async () => {
  assert.equal((await call(vans.POST, 'http://x', 'POST', { action: 'set_vans', count: 2 }, ctx)).status, 200)
  assert.deepEqual([night.van_count, night.capacity], [2, 20])
  book(10, '2026-11-01T00:00:00Z', 'Ann'); book(2, '2026-11-02T00:00:00Z', 'Bob')
  const g = await call(vans.GET, 'http://x', 'GET', undefined, ctx)
  assert.deepEqual([g.json.status.vans[0].guests, g.json.status.newest.guests, g.json.status.newest.ok, g.json.split.vans[1][0].name], [10, 2, false, 'Bob'])

  const ev = await call(events.GET, 'http://localhost/api/events?storefront=bcc')
  assert.deepEqual([ev.json.events[0].remaining, ev.json.events[0].seatsMessage], [8, '🚐 Van 2 is filling up — 2 already in, just need 2 more and it’s on!'])
  assert.equal((await call(checkout.POST, 'http://localhost/api/create-checkout', 'POST', { eventId: night.id, quantity: 3 })).status, 200, 'seat 13–15 can be bought')

  assert.equal((await call(vans.POST, 'http://x', 'POST', { action: 'van2', state: 'closed' }, ctx)).status, 200)
  assert.deepEqual([night.van2_state, night.capacity], ['closed', 12], 'keeps the 12 sold, stops sales')
  assert.equal((await call(checkout.POST, 'http://localhost/api/create-checkout', 'POST', { eventId: night.id, quantity: 1 })).status, 409)
  assert.equal((await call(vans.POST, 'http://x', 'POST', { action: 'van2', state: 'running' }, ctx)).status, 200)
  assert.deepEqual([night.van2_state, night.capacity], ['running', 20])

  assert.equal((await call(vans.POST, 'http://x', 'POST', { action: 'set_vans', count: null }, ctx)).status, 400, 'no "no vans" option')
  assert.equal((await call(vans.POST, 'http://x', 'POST', { action: 'set_host2', name: 'Boom' }, ctx)).status, 200)
  assert.equal(night.host_assigned_2, 'Boom')
  assert.equal((await call(vans.POST, 'http://x', 'POST', { action: 'set_host2', name: 'Ice' }, ctx)).status, 400, 'not the main host')
})

test('van controls are owner-only and Club Crawl only', async () => {
  ;(globalThis as any).__admin = { userId: 'h', role: 'staff', displayName: 'Ice' }
  assert.equal((await call(vans.POST, 'http://x', 'POST', { action: 'set_vans', count: 2 }, ctx)).status, 403)
  ;(globalThis as any).__admin = undefined
  night.product_id = 'p-other'
  db.insertRow('products', { id: 'p-other', slug: 'smc' })
  assert.equal((await call(vans.POST, 'http://x', 'POST', { action: 'set_vans', count: 2 }, ctx)).status, 409)
})

test('reminders: 7 PM summary for tonight once; 8 PM only while van 2 or the checklist is open; secret required', async () => {
  night.event_date = today
  night.van_count = 2; night.capacity = 20
  book(6, '2026-11-01T00:00:00Z'); book(5, '2026-11-02T00:00:00Z')
  const hit = (kind: string, auth = 'Bearer ' + 'v'.repeat(32)) => call(reminders.POST, `http://x/api/cron/van-reminders?kind=${kind}`, 'POST', {}, undefined, { authorization: auth })
  assert.equal((await hit('7pm', 'Bearer nope')).status, 401)

  const r7 = await hit('7pm')
  assert.deepEqual([r7.status, r7.json.sent], [200, 1])
  const mail = (globalThis as any).__mail.sent
  assert.match(mail[0].subject, /7 PM go \/ no-go/)
  assert.ok(mail[0].html.includes('Van 1: 6 guest(s) ✓ runs') && mail[0].html.includes('Van 2: 5 guest(s) ✓ enough'), mail[0].html)
  assert.equal((await hit('7pm')).json.sent, 0, 'once per night')

  assert.ok(mail[0].html.includes('Before 8 PM:') && mail[0].html.includes('Van 2 host assigned'), 'checklist in the 7 PM email')
  assert.ok(mail[0].html.includes('/dashboard/tonight/'), 'links to tonight')

  const r8 = await hit('8pm')
  assert.equal(r8.json.sent, 1)
  assert.match(mail[1].subject, /8 PM: tonight still needs you/)
  night.van2_state = 'running'
  db.tables.van_reminders = []
  assert.equal((await hit('8pm')).json.sent, 1, 'van 2 decided but the checklist is still open')

  // Everything done: no 8 PM email.
  Object.assign(night, { host_assigned_2: 'JJ', meet_up_location: 'DOTF', whatsapp_group_link: 'https://chat.whatsapp.com/x', venue_route: { venue1: 'Sing Sing' } })
  db.insertRow('venue_notices', { event_id: night.id, venue_key: 'venue1', venue: 'Sing Sing', channel: 'line', sent_at: new Date().toISOString() })
  db.tables.van_reminders = []
  assert.equal((await hit('8pm')).json.sent, 0, 'nothing left: no 8 PM reminder')
})

// ── Up to 5 vans (owner, 18 Dec 2026) ──────────────────────────────────
test('3–5 vans: guests fill vans in order; every extra van needs 4; booking page names the van', () => {
  const s = splitVans([P('a', 10, '1'), P('b', 6, '2'), P('c', 4, '3'), P('d', 3, '4')], vanSeats(3))
  assert.deepEqual(s.guests, [10, 10, 3], 'a group goes to the first van it fits in whole')
  const st = vanStatus(s, vanSeats(3), 'open')
  assert.deepEqual(st.vans.map((v) => [v.n, v.min, v.state]), [[1, 5, 'running'], [2, 4, 'running'], [3, 4, 'open']])
  assert.equal(st.newest!.n, 3)
  assert.equal(vanMessage(4, 'open', 40, 31), '🚐 Van 4 is filling up — 1 already in, just need 3 more and it’s on!')
  assert.equal(vanMessage(4, 'open', 40, 30), '🚐 Van 3 is full! Book your spot in Van 4 — just need 4 more and it’s on')
  assert.equal(vanMessage(5, 'open', 50, 31), 'Van 4 is rolling! 🎉', 'vans before the newest one run')
  assert.equal(vanMessage(3, 'open', 30, 17), '🔥 Only 3 spots left in Van 2')
  assert.equal(vanMessage(3, 'open', 30, 26), 'Van 3 is rolling! 🎉 Only 4 spots left')
  assert.equal(vanMessage(5, 'open', 50, 50), null, 'sold out')
})

test('newest van short of 4 → fit its guests by making just enough of the other vans bigger (12)', () => {
  const adv = (vans: number, state: 'open' | 'running' | 'closed', q: number[], big = 0) =>
    vanAdvice(vanStatus(splitVans(q.map((n, i) => P(`p${i}`, n, `${i + 10}`)), vanSeats(vans, big)), vanSeats(vans, big), state))
  let a = adv(3, 'open', [10, 10, 3])
  assert.deepEqual([a.kind, a.plan], ['bigger_vans', { vanCount: 2, bigVans: 2, seats: 24 }], '23 guests: Van 1 and 2 bigger')
  a = adv(3, 'open', [10, 10, 1])
  assert.deepEqual(a.plan, { vanCount: 2, bigVans: 1, seats: 22 }, '21 guests: only one bigger van')
  a = adv(4, 'open', [10, 10, 10, 3])
  assert.deepEqual(a.plan, { vanCount: 3, bigVans: 2, seats: 34 }, '33 guests')
  assert.equal(adv(2, 'open', [10, 3]).kind, 'owner_call', '13 guests won’t fit one bigger van')
  assert.equal(adv(3, 'open', [10, 10, 4]).kind, 'run', 'Van 3 has 4')
  assert.equal(adv(3, 'running', [10, 10, 2]).kind, 'run', 'owner already said run')
  assert.equal(adv(2, 'running', [12, 11], 2).kind, 'run', 'after bigger vans')
  assert.deepEqual([biggerVansPlan(5, 43), biggerVansPlan(5, 49)], [{ vanCount: 4, bigVans: 2, seats: 44 }, null])
})

test('owner: + Add van up to 5 (capacity 10 a van), − Remove only an empty van, a host per van, Use bigger vans', async () => {
  const post = (body: object) => call(vans.POST, 'http://x', 'POST', body, ctx)
  assert.equal((await post({ action: 'set_vans', count: 2 })).status, 200)
  for (const want of [30, 40, 50]) {
    assert.equal((await post({ action: 'add_van' })).status, 200)
    assert.equal(night.capacity, want)
  }
  assert.deepEqual([night.van_count, night.van2_state], [5, 'open'])
  assert.equal((await post({ action: 'add_van' })).status, 409, 'no 6th van')
  assert.equal((await post({ action: 'remove_van' })).status, 200)
  assert.deepEqual([night.van_count, night.capacity, night.van2_state], [4, 40, 'open'])

  assert.equal((await post({ action: 'set_host', van: 3, name: 'JJ' })).status, 200)
  assert.equal((await post({ action: 'set_host', van: 4, name: 'Boom' })).status, 200)
  assert.deepEqual(night.extra_hosts, ['JJ', 'Boom'])
  assert.equal((await post({ action: 'set_host', van: 2, name: 'JJ' })).status, 400, 'JJ already hosts Van 3')
  assert.equal((await post({ action: 'set_host', van: 5, name: 'Max' })).status, 400, 'no Van 5 now')
  const g = await call(vans.GET, 'http://x', 'GET', undefined, ctx)
  assert.deepEqual(g.json.hosts, ['Ice', null, 'JJ', 'Boom'])

  // 23 guests on 3 vans: Van 3 has 3 → drop it, Van 1 and 2 bigger.
  assert.equal((await post({ action: 'remove_van' })).status, 200)
  book(10, '2026-11-01T00:00:00Z', 'A'); book(10, '2026-11-02T00:00:00Z', 'B'); book(3, '2026-11-03T00:00:00Z', 'C')
  assert.equal((await post({ action: 'remove_van' })).status, 409, 'Van 3 has guests')
  const before = await call(vans.GET, 'http://x', 'GET', undefined, ctx)
  assert.deepEqual([before.json.advice.kind, before.json.advice.plan], ['bigger_vans', { vanCount: 2, bigVans: 2, seats: 24 }])
  assert.equal((await post({ action: 'bigger_vans' })).status, 200)
  assert.deepEqual([night.van_count, night.big_vans, night.capacity, night.van2_state, night.extra_hosts], [2, 2, 24, 'running', []])
  const after = await call(vans.GET, 'http://x', 'GET', undefined, ctx)
  assert.deepEqual([after.json.status.vans.map((v: any) => [v.seats, v.guests]), after.json.split.over.length, after.json.advice.kind], [[[12, 12], [12, 11]], 0, 'run'])
})

test('a staff host of Van 3 sees and can work the night', async () => {
  const hostEvents = await import('../app/api/admin/host/events/route.ts')
  night.extra_hosts = ['JJ']
  ;(globalThis as any).__admin = { userId: 'h', role: 'staff', displayName: 'JJ' }
  const r = await call(hostEvents.GET, 'http://x/api/admin/host/events')
  assert.equal(r.status, 200, JSON.stringify(r.json))
  assert.ok(JSON.stringify(r.json).includes(night.id))
  ;(globalThis as any).__admin = undefined
})

test('a group is only spread over vans when no van can take it whole', () => {
  const s = splitVans([P('a', 10, '1'), P('b', 10, '2'), P('c', 3, '3')], vanSeats(2, 2))
  assert.deepEqual([s.guests, s.over.length], [[12, 11], 0])
  assert.deepEqual(s.vans.map((v) => v.filter((p) => p.id === 'c').map((p) => p.quantity)), [[2], [1]])
  assert.deepEqual(splitVans([P('a', 10, '1'), P('b', 10, '2'), P('c', 5, '3')], vanSeats(2, 2)).over.map((p) => p.id), ['c'], 'no room: over')
})
