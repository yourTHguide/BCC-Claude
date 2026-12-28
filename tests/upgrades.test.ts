// "Move and charge the difference": request → guest pays → moved, and every
// way it can go wrong. Runs the real routes, webhook included.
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
const guest = await import('../app/api/upgrade/[token]/route.ts')
const webhook = await import('../app/api/webhook/route.ts')
const credits = await import('../app/api/admin/credits/route.ts')
const { seatsTaken, seatKey } = await import('../lib/bookingAvailability.ts')
const { payUpgrade, completeUpgrade } = await import('../lib/upgrades.ts')

const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)
const JAN = '11111111-1111-4111-8111-111111111111', NYE = '22222222-2222-4222-8222-222222222222'
let db: FakeDb, jan: any, nye: any, bart: any
const S = () => (globalThis as any).__stripe
const mails = () => (globalThis as any).__mail.sent as any[]
beforeEach(() => {
  db = new FakeDb()
  Object.assign(globalThis as any, { __db: db, __mail: { sent: [], next: [] }, __stripe: { sessions: [], refunds: [] }, __admin: undefined })
  const product = db.insertRow('products', { id: 'p-bcc', slug: 'bangkok-club-crawl', name: 'Bangkok Club Crawl', status: 'active', default_price: 1200, default_start_time: '21:30:00', visible_bcc: true, visible_bnt: false })
  const base = { product_id: product.id, is_open: true, operation_verdict: 'Pending', start_time_override: null, van2_state: 'open', big_vans: 0 }
  jan = db.insertRow('event_dates', { ...base, id: JAN, event_date: day(6), night_slug: 'tgif', night_name: 'TGIF Bangkok', capacity: 10, van_count: 1, price_override: null })
  nye = db.insertRow('event_dates', { ...base, id: NYE, event_date: day(5), night_slug: 'nye-crawl', night_name: 'NYE CRAWL', capacity: 52, van_count: 5, big_vans: 1, price_override: 2000 })
  db.insertRow('ota_bookings', { event_date: nye.event_date, night_slug: 'nye-crawl', quantity: 50, booking_status: null, source: 'airbnb' })
  bart = db.insertRow('bookings', { id: 'bart', event_id: JAN, event_date: jan.event_date, night_slug: 'tgif', night_name: 'TGIF Bangkok', status: 'confirmed', booking_status: null, quantity: 1, guest_name: 'Bart L', guest_email: 'bart@example.test', total_paid: 1200, credit_used: 0, price_per_person: 1200, stripe_payment_id: 'pi_first', ticket_token: 'tick', notes: null, guest_id: null })
})
const req = (body?: object) => new NextRequest('http://x', body ? { method: 'POST', body: JSON.stringify(body) } : undefined)
const out = async (r: Response) => ({ status: r.status, json: await r.json() })
const own = async (body: object, id = 'bart', table = 'bookings') => out(await change.POST(req(body), { params: { table, id } }))
const panel = async () => (await out(await change.GET(req(), { params: { table: 'bookings', id: 'bart' } }))).json
const see = async (t: string) => out(await guest.GET(req(), { params: { token: t } }))
const act = async (t: string, action: string) => out(await guest.POST(req({ action }), { params: { token: t } }))
const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString()
const ask = (extra: object = {}) => own({ action: 'charge', targetEventId: NYE, deadline: inHours(18), ...extra })
const up = () => db.tables.booking_upgrades.at(-1)!
const taken = async () => (await seatsTaken(db as any, [nye])).get(seatKey(nye)) ?? 0
const pay = async (o: any = {}, type = 'checkout.session.completed') => out(await webhook.POST(req({ type, data: { object: { id: 'cs_1', payment_status: 'paid', currency: 'thb', amount_total: 80000, payment_intent: 'pi_800', customer_details: { name: 'X', email: 'x@example.test' }, metadata: { flow: 'upgrade', upgrade_id: up().id }, ...o } } })))

test('happy path: request, seat held, paid, moved once, both payments counted; no second booking', async () => {
  assert.equal((await panel()).dates.find((x: any) => x.eventId === NYE).price, 2000)
  const r = await ask()
  assert.deepEqual([r.status, r.json.amount, r.json.email], [200, 800, 'sent'], JSON.stringify(r.json))
  assert.match(mails()[0].subject, /Move to NYE CRAWL\? Pay ฿800/)
  assert.equal(await taken(), 51, 'seat held for Bart')
  assert.deepEqual([bart.event_id, bart.total_paid], [JAN, 1200], 'nothing changes before payment')
  assert.equal((await panel()).upgrade.state, 'open')

  const v = await see(up().token)
  assert.deepEqual([v.json.state, v.json.canPay, v.json.amount, v.json.from.date, v.json.to.nightName], ['open', true, 800, jan.event_date, 'NYE CRAWL'])
  assert.ok(!JSON.stringify(v.json).includes('bart@example.test'), 'no email on the public page')
  const p = await act(up().token, 'pay')
  assert.match(p.json.url, /checkout\.stripe\.test/)
  const s = S().sessions[0]
  assert.deepEqual([s.line_items[0].price_data.unit_amount, s.customer_email, s.metadata], [80000, 'bart@example.test', { flow: 'upgrade', upgrade_id: up().id }])
  await act(up().token, 'pay')
  assert.equal(S().sessions.length, 1, 'the same payment page is reused')

  assert.deepEqual((await pay()).json.outcome, 'moved')
  assert.deepEqual([bart.event_id, bart.event_date, bart.night_slug, bart.total_paid, bart.price_per_person, bart.status, bart.booking_status], [NYE, nye.event_date, 'nye-crawl', 2000, 2000, 'confirmed', 'rescheduled'])
  assert.equal(db.tables.bookings.length, 1, 'no second booking')
  assert.equal(await taken(), 51, 'counted once, not held and booked')
  assert.equal(mails().filter((m) => m.to === 'bart@example.test' && /date has changed/.test(m.subject)).length, 1)
  assert.match(mails().find((m) => /date has changed/.test(m.subject)).html, /ticket\/tick/)
  assert.ok(mails().some((m) => m.to === 'owner@example.test' && /paid ฿800 and was moved/.test(m.subject)))
  const n = mails().length
  assert.equal((await pay()).json.outcome, 'duplicate')
  assert.equal((await pay({}, 'checkout.session.async_payment_succeeded')).json.outcome, 'duplicate')
  assert.deepEqual([bart.total_paid, mails().length, S().refunds.length], [2000, n, 0], 'Stripe repeats change nothing')
  assert.deepEqual([(await see(up().token)).json.state, (await panel()).upgrade.state], ['moved', 'moved'])
})

test('unpaid PromptPay changes nothing until the money arrives', async () => {
  await ask()
  assert.equal((await pay({ payment_status: 'unpaid' })).json.pending, 'unpaid')
  assert.equal(bart.event_id, JAN)
  assert.equal((await pay({}, 'checkout.session.async_payment_succeeded')).json.outcome, 'moved')
})

test('refund after the move returns both payments; a failed second refund is reported', async () => {
  await ask(); await pay()
  const r = await own({ action: 'refund' })
  assert.equal(r.status, 200, JSON.stringify(r.json))
  assert.deepEqual(S().refunds.map((x: any) => x.payment_intent), ['pi_first', 'pi_800'])
  assert.deepEqual([bart.status, bart.booking_status, !!up().refunded_at], ['cancelled', 'refunded', true])
})
test('if the second refund fails the owner is told and it is written on the booking', async () => {
  await ask(); await pay()
  const { stripe } = await import('../lib/stripe.ts').catch(() => import('./helpers/stubs/stripe.ts')) as any
  const { stripe: stub } = await import('./helpers/stubs/stripe.ts') as any
  const real = stub.refunds.create
  stub.refunds.create = async (p: any) => { if (p.payment_intent === 'pi_800') throw new Error('card closed'); return real(p) }
  try {
    const r = await own({ action: 'refund' })
    assert.equal(r.status, 200)
    assert.match(r.json.warning, /NOT refunded: ฿800 \(pi_800\)/)
    assert.match(bart.notes, /NOT REFUNDED/)
    assert.equal(up().refunded_at ?? null, null)
  } finally { stub.refunds.create = real }
  void stripe
})

test('no thanks, withdrawn or late: stays put, seat released, no payment possible', async () => {
  await ask()
  assert.equal((await act(up().token, 'decline')).status, 200)
  assert.deepEqual([await taken(), bart.event_id, (await panel()).upgrade.state, (await see(up().token)).json.canPay], [50, JAN, 'declined', false])
  assert.equal((await act(up().token, 'pay')).status, 409)

  await ask()
  await act(up().token, 'pay')
  assert.equal((await own({ action: 'withdraw_charge' })).status, 200)
  assert.deepEqual([await taken(), S().expired.length], [50, 1], 'open payment page is closed too')

  await ask()
  up().deadline = up().hold_until = inHours(-1)
  assert.deepEqual([await taken(), (await panel()).upgrade.state], [50, 'expired'])
  assert.equal((await act(up().token, 'pay')).status, 409)
  assert.equal((await ask()).status, 200, 'a new request can follow')
})

test('paying across the deadline: seat stays held for the payment and the move still happens', async () => {
  await ask({ deadline: inHours(1) })
  const almost = new Date(Date.parse(up().deadline) - 60_000)
  assert.ok((await payUpgrade(db as any, up().token, almost)).url)
  assert.ok(Date.parse(up().hold_until) > Date.parse(up().deadline))
  up().deadline = inHours(-0.1)
  assert.equal(await taken(), 51)
  assert.equal((await pay()).json.outcome, 'moved')
})

test('money that arrives too late is sent back: withdrawn, booking cancelled, moved another way, paid twice', async () => {
  await ask(); await own({ action: 'withdraw_charge' })
  assert.equal((await pay()).json.outcome, 'refunded')
  assert.deepEqual([S().refunds.length, bart.total_paid, bart.event_id], [1, 1200, JAN])
  assert.ok(mails().some((m) => /Move payment refunded: Bart L/.test(m.subject)))

  await ask(); await pay({ payment_intent: 'pi_a' })
  assert.equal((await pay({ id: 'cs_2', payment_intent: 'pi_b' })).json.outcome, 'refunded')
  assert.equal(S().refunds.at(-1).payment_intent, 'pi_b')
  assert.equal(bart.total_paid, 2000)
})
test('cancelling, moving or sending a choice link closes an open request', async () => {
  await ask(); await own({ action: 'move', targetEventId: NYE })
  assert.deepEqual([up().status, bart.event_id, await taken()], ['cancelled', NYE, 51])
  assert.equal((await pay()).json.outcome, 'refunded')
  assert.equal(bart.total_paid, 1200)
})
test('sending a request closes an open choice link, so the 48 h credit can’t fire', async () => {
  const o = db.insertRow('booking_options', { booking_id: 'bart', event_id: JAN, reason: 'owner_choice', token: 't', status: 'sent', sent_at: new Date().toISOString() })
  await ask()
  assert.equal(o.status, 'cancelled')
  await own({ action: 'offer', allowed: ['move', 'refund'] })
  assert.equal(up().status, 'cancelled')
})

test('a problem halfway: Stripe is told to retry, and the retry finishes without adding the money twice', async () => {
  await ask()
  db.failRules.push({ table: 'booking_upgrades', op: 'update', when: (b: any) => 'moved_at' in b.payload })
  assert.equal((await pay()).status, 500)
  assert.equal((await pay()).json.outcome, 'moved')
  assert.deepEqual([bart.total_paid, bart.event_id, S().refunds.length], [2000, NYE, 0])
  assert.equal(mails().filter((m) => /date has changed/.test(m.subject)).length, 1)
})

test('full night needs the owner’s tick; wrong amount is refunded; bad requests refused; owner only', async () => {
  nye.capacity = 50
  assert.equal((await ask()).status, 409)
  assert.equal((await ask({ force: true })).status, 200)
  assert.equal((await pay({ amount_total: 100 })).json.outcome, 'refunded')
  assert.equal(bart.event_id, JAN)
  nye.price_override = 1200
  assert.match((await ask()).json.error, /no difference/)
  nye.price_override = 2000
  assert.equal((await ask({ deadline: 'soon' })).status, 400)
  assert.equal((await ask({ deadline: inHours(-1) })).status, 400)
  assert.equal((await ask({ deadline: inHours(24 * 8) })).status, 400)
  assert.equal((await ask({ targetEventId: JAN })).status, 400)
  assert.equal((await own({ action: 'charge', targetEventId: NYE, deadline: inHours(5) }, db.tables.ota_bookings[0].id, 'ota_bookings')).status, 400)
  assert.equal((await see('nope')).status, 404)
  ;(globalThis as any).__admin = { userId: 'h', role: 'staff', email: null, displayName: 'JJ' }
  assert.equal((await ask()).status, 403)
})

test('group and part-paid-with-credit: the difference is right', async () => {
  Object.assign(bart, { quantity: 3, total_paid: 2400, credit_used: 1200 })
  const r = await ask({ force: true })
  assert.equal(r.json.amount, 3 * 2000 - 3600)
  await pay({ amount_total: 240000 })
  assert.deepEqual([bart.total_paid, bart.price_per_person], [4800, 2000])
})

test('credit from an upgraded booking refunds to both payments', async () => {
  await ask(); await pay()
  bart.guest_id = db.insertRow('guests', { id: 'g', email: 'bart@example.test' }).id
  assert.equal((await own({ action: 'credit' })).status, 200)
  const c = db.tables.guest_credits[0]
  assert.equal(c.amount, 2000)
  assert.equal((await out(await credits.POST(req({ creditId: c.id })))).status, 200)
  assert.deepEqual(S().refunds, [{ payment_intent: 'pi_first', amount: 120000 }, { payment_intent: 'pi_800' }])
})

test('the calendar survives a problem reading held seats; normal website bookings still create a booking', async () => {
  db.failRules.push({ table: 'booking_upgrades', op: 'select' })
  assert.equal(await taken(), 50)
  const r = await out(await webhook.POST(req({ type: 'checkout.session.completed', data: { object: { id: 'cs_new', payment_status: 'paid', amount_total: 120000, payment_intent: 'pi_n', customer_details: { name: 'New Guest', email: 'new@example.test' }, metadata: { night_slug: 'tgif', night_name: 'TGIF Bangkok', event_date: jan.event_date, event_id: JAN, product_id: 'p-bcc', product_slug: 'bangkok-club-crawl', quantity: '1', formatted_date: 'x' } } } })))
  assert.equal(r.status, 200)
  assert.deepEqual([db.tables.bookings.length, db.tables.bookings[1].total_paid, db.tables.bookings[1].event_id], [2, 1200, JAN])
  void completeUpgrade
})
