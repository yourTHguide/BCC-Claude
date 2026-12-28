// Guests pick a night at another price themselves: dearer → pay the
// difference first; cheaper → the rest is kept as credit. Real routes.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { FakeDb } from './helpers/fakeDb.ts'

delete process.env.VERCEL_ENV
process.env.RESEND_FROM = 'test@example.test'
process.env.ADMIN_NOTIFY_EMAIL = 'owner@example.test'
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test'
globalThis.fetch = (async () => { throw new Error('network is blocked in this test') }) as typeof fetch

const change = await import('../app/api/admin/change-booking/[table]/[id]/route.ts')
const vans = await import('../app/api/admin/vans/[eventId]/route.ts')
const mine = await import('../app/api/my-booking/[token]/route.ts')
const upg = await import('../app/api/upgrade/[token]/route.ts')
const webhook = await import('../app/api/webhook/route.ts')
const creditsApi = await import('../app/api/admin/credits/route.ts')
const { runOptionTimers } = await import('../lib/bookingOptions.ts')
const { requestChange, guestMoveOptions, resolveRequest } = await import('../lib/selfService.ts')
const { priceGap } = await import('../lib/priceGap.ts')

const day = (n: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(Date.now() + n * 864e5))
const B = '99999999-9999-4999-8999-999999999999'
const ids = { from: 'aaaaaaaa-0000-4000-8000-000000000001', dear: 'aaaaaaaa-0000-4000-8000-000000000002', cheap: 'aaaaaaaa-0000-4000-8000-000000000003', same: 'aaaaaaaa-0000-4000-8000-000000000004' }
const guest = { id: 'g1', email: 'ann@example.test', name: 'Ann' }
let db: FakeDb, b: any, n: Record<string, any>
const S = () => (globalThis as any).__stripe
const mails = () => (globalThis as any).__mail.sent as any[]
beforeEach(() => {
  db = new FakeDb()
  Object.assign(globalThis as any, { __db: db, __mail: { sent: [], next: [] }, __stripe: { sessions: [], refunds: [] }, __admin: undefined })
  db.insertRow('products', { id: 'p-bcc', slug: 'bangkok-club-crawl', name: 'Bangkok Club Crawl', status: 'active', default_price: 1200, default_start_time: '21:30:00', visible_bcc: true, visible_bnt: false })
  const ev = (id: string, d: number, name: string, price: number | null) => db.insertRow('event_dates', { id, product_id: 'p-bcc', event_date: day(d), night_slug: 'tgif', night_name: name, is_open: true, capacity: 10, van_count: 1, big_vans: 0, van2_state: 'open', operation_verdict: 'Pending', start_time_override: null, price_override: price })
  n = { from: ev(ids.from, 10, 'TGIF', null), dear: ev(ids.dear, 11, 'Big Night', 1500), cheap: ev(ids.cheap, 12, 'Easy Night', 900), same: ev(ids.same, 13, 'Same Night', null) }
  db.insertRow('guests', guest)
  b = db.insertRow('bookings', { id: B, event_id: ids.from, event_date: n.from.event_date, night_slug: 'tgif', night_name: 'TGIF', product_id: 'p-bcc', status: 'confirmed', booking_status: null, quantity: 2, guest_name: 'Ann Lee', guest_email: guest.email, guest_id: 'g1', total_paid: 2400, credit_used: 0, price_per_person: 1200, stripe_payment_id: 'pi_1', ticket_token: 'tick', notes: null, is_test: false })
})
const req = (body?: object) => new NextRequest('http://x', body ? { method: 'POST', body: JSON.stringify(body) } : undefined)
const out = async (r: Response) => ({ status: r.status, json: await r.json() })
const own = async (body: object) => out(await change.POST(req(body), { params: { table: 'bookings', id: B } }))
const opt = () => db.tables.booking_options.at(-1)!
const offer = async (extra: object = {}) => { const r = await own({ action: 'offer', allowed: ['refund', 'credit', 'move'], ...extra }); assert.equal(r.status, 200, JSON.stringify(r.json)) }
const see = async () => (await out(await mine.GET(req(), { params: { token: opt().token } }))).json
const pick = async (body: object) => out(await mine.POST(req(body), { params: { token: opt().token } }))
const on = async (k: string) => (await see()).dates.find((x: any) => x.eventId === ids[k as 'dear'])
const up = () => db.tables.booking_upgrades.at(-1)!
const pay = async (amount: number, pi = 'pi_2') => out(await webhook.POST(req({ type: 'checkout.session.completed', data: { object: { id: 'cs_1', payment_status: 'paid', currency: 'thb', amount_total: amount * 100, payment_intent: pi, customer_details: {}, metadata: { flow: 'upgrade', upgrade_id: up().id } } } })))
const credit = () => db.tables.guest_credits ?? []

test('the price rule: groups, discounts, comps, credit bookings', () => {
  const g = (fromPrice: number | null, toPrice: number | null, quantity: number, paid: number) => { const r = priceGap({ fromPrice, toPrice, quantity, paid }); return [r.pay, r.credit] }
  assert.deepEqual(g(1200, 1500, 1, 1200), [300, 0])
  assert.deepEqual(g(1200, 1500, 3, 3600), [900, 0])
  assert.deepEqual(g(1500, 900, 2, 3000), [0, 1200])
  assert.deepEqual(g(1200, 1200, 1, 1000), [0, 0], 'booked with a discount, same price: free')
  assert.deepEqual(g(1200, 1500, 1, 1000), [300, 0], 'keeps their discount')
  assert.deepEqual(g(1500, 1200, 1, 1300), [0, 100], 'never more back than they overpaid')
  assert.deepEqual(g(1500, 1200, 1, 0), [0, 0], 'free ticket: no credit')
  assert.deepEqual(g(1200, null, 1, 1200), [0, 0])
  assert.deepEqual(g(1200, 1210, 1, 1200), [0, 0], 'too small to charge')
})

test('every date shows its difference; a dearer night goes to payment and only then moves', async () => {
  await offer()
  const d = await see()
  const gap = Object.fromEntries(d.dates.map((x: any) => [x.eventId, [x.pay, x.credit]]))
  assert.deepEqual([gap[ids.dear], gap[ids.cheap], gap[ids.same]], [[600, 0], [0, 600], [0, 0]])
  const r = await pick({ choice: 'move', preferredDate: n.dear.event_date })
  assert.match(r.json.url, /checkout\.stripe\.test/)
  assert.equal(r.json.done, false)
  assert.equal(S().sessions[0].line_items[0].price_data.unit_amount, 60000)
  assert.deepEqual([b.event_id, b.total_paid, opt().status], [ids.from, 2400, 'sent'], 'nothing changes before paying')
  assert.equal(mails().filter((m) => /Pay ฿/.test(m.subject)).length, 0, 'no email: they are already on the payment page')
  // Back from Stripe without paying: seats still theirs, same payment page again.
  assert.ok(await on('dear'))
  assert.match((await pick({ choice: 'move', preferredDate: n.dear.event_date })).json.url, /stripe/)
  assert.equal(S().sessions.length, 1)
  assert.equal((await pay(600)).json.outcome, 'moved')
  assert.deepEqual([b.event_id, b.total_paid, b.price_per_person, opt().status, opt().resolution], [ids.dear, 3000, 1500, 'resolved', 'moved'])
  assert.equal(credit().length, 0)
  assert.equal((await see()).status, 'resolved')
})

test('last seats held for a guest who is paying: they still see the night, others do not', async () => {
  n.dear.capacity = 2
  await offer(); await pick({ choice: 'move', preferredDate: n.dear.event_date })
  assert.ok(await on('dear'))
  const other = db.insertRow('bookings', { ...b, id: '88888888-8888-4888-8888-888888888888', quantity: 1, total_paid: 1200 })
  const o: any = await guestMoveOptions(db as any, guest, other.id)
  assert.ok(!o.body.dates.some((x: any) => x.eventId === ids.dear))
})

test('changed their mind at payment: back to the options, then a cheaper night with credit', async () => {
  await offer(); await pick({ choice: 'move', preferredDate: n.dear.event_date })
  const v = await out(await upg.GET(req(), { params: { token: up().token } }))
  assert.equal(v.json.chooseUrl, `/my-booking/${opt().token}`)
  await upg.POST(req({ action: 'decline' }), { params: { token: up().token } })
  assert.equal(mails().filter((m) => /said no/.test(m.subject)).length, 0)
  const r = await pick({ choice: 'move', preferredDate: n.cheap.event_date })
  assert.equal(r.json.done, true)
  assert.deepEqual([b.event_id, b.total_paid, b.price_per_person], [ids.cheap, 1800, 900])
  const c = credit()
  assert.deepEqual([c.length, c[0].amount, c[0].guest_id, c[0].source_booking_id, c[0].reason], [1, 600, 'g1', B, 'cheaper_night'])
  assert.match(mails().at(-1).html, /kept ฿600 as credit/)
  assert.equal((await see()).credit, 600)
  assert.equal((await pick({ choice: 'move', preferredDate: n.same.event_date })).status, 409)
  assert.equal(credit().length, 1)
})

test('same price: moved at once, no charge, no credit', async () => {
  await offer()
  assert.equal((await pick({ choice: 'move', preferredDate: n.same.event_date })).json.done, true)
  assert.deepEqual([b.event_id, b.total_paid, credit().length, S().sessions.length], [ids.same, 2400, 0, 0])
})

test('a suggested dearer night shows the price, and yes goes to payment', async () => {
  await offer({ proposedEventId: undefined, targetEventId: ids.dear })
  const d = await see()
  assert.deepEqual([d.proposed.pay, d.proposed.onSale], [600, true])
  assert.match((await pick({ choice: 'accept' })).json.url, /stripe/)
  assert.equal(b.event_id, ids.from)
})

test('dearer night that is full: owner says yes → payment link by email, moved only after paying', async () => {
  n.dear.capacity = 1
  await offer({ targetEventId: ids.dear })
  const r = await pick({ choice: 'accept' })
  assert.deepEqual([r.json.done, r.json.url, opt().status], [false, undefined, 'chosen'])
  const approve = async () => out(await vans.POST(req({ action: 'resolve', optionId: opt().id, resolution: 'moved' }), { params: { eventId: ids.from } }))
  assert.equal((await approve()).status, 409, 'still full')
  assert.equal(opt().status, 'chosen')
  n.dear.capacity = 10
  const ok = await approve()
  assert.deepEqual([ok.status, ok.json.awaitingPayment], [200, 600], JSON.stringify(ok.json))
  assert.deepEqual([b.event_id, opt().status], [ids.from, 'sent'], 'not moved for free')
  assert.match(mails().at(-1).subject, /Pay ฿600 to confirm/)
  assert.match(mails().at(-1).html, /Choose something else/)
  await pay(600)
  assert.deepEqual([b.event_id, opt().status], [ids.dear, 'resolved'])
})

test('48 h rule: never turns a booking into credit while the guest is paying', async () => {
  await offer(); await pick({ choice: 'move', preferredDate: n.dear.event_date })
  opt().sent_at = new Date(Date.now() - 49 * 3600e3).toISOString()
  assert.equal((await runOptionTimers(db as any)).credited, 0)
  up().hold_until = new Date(Date.now() - 1000).toISOString()
  assert.equal((await runOptionTimers(db as any)).credited, 1)
  assert.equal((await pay(600)).json.outcome, 'refunded', 'a very late payment goes back')
})

test('when BCC moves the night, the guest never pays more', async () => {
  const r = await own({ action: 'propose', targetEventId: ids.dear })
  assert.equal(r.status, 200, JSON.stringify(r.json))
  assert.ok(!(await see()).proposed.pay)
  assert.equal((await pick({ choice: 'accept' })).json.done, true)
  assert.deepEqual([b.event_id, b.total_paid], [ids.dear, 2400])
})

test('refund after a cheaper move: only the rest goes to the card, credit refunds separately', async () => {
  await offer(); await pick({ choice: 'move', preferredDate: n.cheap.event_date })
  assert.equal((await own({ action: 'refund' })).status, 200)
  assert.deepEqual(S().refunds, [{ payment_intent: 'pi_1', amount: 180000 }])
  assert.equal((await out(await creditsApi.POST(req({ creditId: credit()[0].id })))).status, 200)
  assert.deepEqual(S().refunds.map((x: any) => x.amount), [180000, 60000], 'together exactly what they paid')
})
test('up then down: automatic refunds stop and say what to do by hand', async () => {
  await offer(); await pick({ choice: 'move', preferredDate: n.dear.event_date }); await pay(600)
  await offer(); await pick({ choice: 'move', preferredDate: n.same.event_date })
  assert.deepEqual([b.total_paid, credit()[0].amount], [2400, 600])
  assert.match((await own({ action: 'refund' })).json.error, /฿2400 by hand/)
  assert.equal((await out(await creditsApi.POST(req({ creditId: credit()[0].id })))).status, 409)
  assert.deepEqual([S().refunds.length, b.status], [0, 'confirmed'])
})

test('My account: dearer → payment; cheaper → credit once, even on a double click', async () => {
  const o: any = await guestMoveOptions(db as any, guest, B)
  assert.deepEqual(o.body.dates.map((x: any) => [x.pay, x.credit]), [[600, 0], [0, 600], [0, 0]])
  const r: any = await requestChange(db as any, guest, { bookingId: B, kind: 'move', targetEventId: ids.dear })
  assert.match(r.body.url, /stripe/); assert.equal(b.event_id, ids.from)
  await Promise.all([0, 1].map(() => requestChange(db as any, guest, { bookingId: B, kind: 'move', targetEventId: ids.cheap })))
  assert.deepEqual([b.event_id, b.total_paid, credit().length], [ids.cheap, 1800, 1])
  assert.equal(up().status, 'cancelled', 'the unpaid request is closed')
})
test('My account inside 7 days: owner approves a dearer night → payment link, not a free move', async () => {
  n.from.event_date = b.event_date = day(4)
  const r: any = await requestChange(db as any, guest, { bookingId: B, kind: 'move', targetEventId: ids.dear })
  assert.equal(r.body.done, false)
  assert.match(mails().at(-1).html, /฿600 more/)
  const a: any = await resolveRequest(db as any, db.tables.booking_change_requests[0].id, true, 'Guide')
  assert.deepEqual([a.status, b.event_id], [200, ids.from])
  assert.match(mails().at(-1).subject, /Pay ฿600/)
  await pay(600)
  assert.equal(b.event_id, ids.dear)
})
test('withdrawing the link also closes an unpaid request', async () => {
  await offer(); await pick({ choice: 'move', preferredDate: n.dear.event_date })
  await own({ action: 'withdraw' })
  assert.equal(up().status, 'cancelled')
})
