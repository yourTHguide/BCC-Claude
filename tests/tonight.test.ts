// Tonight page (ops Phase 3): 7 PM money estimates, 8 PM checklist, venue
// messages by WhatsApp or LINE, Mission Control to-do and activity feed.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { FakeDb } from './helpers/fakeDb.ts'

delete process.env.VERCEL_ENV
globalThis.fetch = (async () => { throw new Error('network is blocked in this test') }) as typeof fetch

const { loadTonight, shareUrl, checklist } = await import('../lib/tonight.ts')
const { buildMissionControl } = await import('../lib/missionControl.ts')
const route = await import('../app/api/admin/tonight/[eventId]/route.ts')

const bkk = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(d)
const NOW = new Date(`${bkk(new Date())}T12:30:00Z`)   // 7:30 PM Bangkok
const today = bkk(NOW)
const plus = (n: number) => new Date(Date.parse(today + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)
const ID = '44444444-4444-4444-8444-444444444444'
let db: FakeDb
let night: any

beforeEach(() => {
  db = new FakeDb()
  Object.assign(globalThis as any, { __db: db, __mail: { sent: [], next: [] }, __admin: undefined })
  db.insertRow('products', { id: 'p-bcc', slug: 'bangkok-club-crawl', status: 'active' })
  night = db.insertRow('event_dates', { id: ID, product_id: 'p-bcc', event_date: today, night_slug: 'tgif', night_name: 'TGIF Bangkok', is_open: true, capacity: 10, van_count: 1, van2_state: 'open', operation_verdict: 'Pending', host_assigned: 'Ice', host_assigned_2: null, host_fee_final: null, host_payment_status: 'Not calculated', meet_up_location: 'DOTF', whatsapp_group_link: null, venue_route: { venue1: 'Sing Sing', venue2: 'Havana Social' } })
  // Tonight: website 2 guests paid ฿2,400; Airbnb 3 guests not paid out yet; one solo.
  db.insertRow('bookings', { id: 'b1', event_date: today, night_slug: 'tgif', status: 'confirmed', quantity: 2, total_paid: 2400, guest_name: 'A', created_at: '2026-11-01T00:00:00Z' })
  db.insertRow('ota_bookings', { id: 'o1', event_date: today, night_slug: 'tgif', source: 'airbnb', quantity: 3, total_paid: 3900, guest_name: 'B', created_at: '2026-11-02T00:00:00Z' })
  db.insertRow('ota_bookings', { id: 'o2', event_date: today, night_slug: 'tgif', source: 'viator', quantity: 1, total_paid: 1300, guest_name: 'C', created_at: '2026-11-03T00:00:00Z' })
  // History: Airbnb paid out ฿1,000 per guest after fees; 1 of 4 no-show; usual host fee ฿1,500, other ฿2,000.
  db.insertRow('ota_bookings', { id: 'h1', event_date: plus(-10), night_slug: 'tgif', source: 'airbnb', quantity: 4, gross_amount: 5200, platform_fee: 1200, payout_ref: 'PO-1', attendance_status: 'checked_in', created_at: '2026-10-01T00:00:00Z' })
  db.insertRow('ota_bookings', { id: 'h2', event_date: plus(-11), night_slug: 'tgif', source: 'airbnb', quantity: 2, gross_amount: 2600, platform_fee: 600, payout_ref: 'PO-1', attendance_status: 'no_show', created_at: '2026-10-01T00:00:00Z' })
  db.insertRow('event_dates', { id: 'old', product_id: 'p-bcc', event_date: plus(-10), night_slug: 'tgif', night_name: 'TGIF Bangkok', host_fee_final: 1500, host_assigned: 'Ice' })
  db.insertRow('expenses', { event_date: plus(-10), night_slug: 'tgif', category: 'van', amount: 2000 })
  db.insertRow('expenses', { event_date: plus(-10), night_slug: 'tgif', category: 'host_pay', amount: 1500 })
})

async function call(handler: Function, method: 'GET' | 'POST', body?: object) {
  const req = new NextRequest(`http://x/api/admin/tonight/${ID}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const res: Response = await handler(req, { params: { eventId: ID } })
  return { status: res.status, json: await res.json() }
}

test('money: website paid + OTA estimated from past payouts per platform; costs from past nights', async () => {
  const t = (await loadTonight(db as any, ID, NOW))!
  assert.equal(t.guests, 6)
  assert.equal(t.money.website, 2400)
  const airbnb = t.money.ota.find((o) => o.source === 'airbnb')!
  assert.deepEqual([airbnb.guests, airbnb.net, airbnb.estimated], [3, 3000, true], 'past payouts: ฿1,000/guest after fees')
  assert.match(airbnb.basis, /payouts/)
  const viator = t.money.ota.find((o) => o.source === 'viator')!
  assert.equal(viator.net, 1300, 'no payout history: booking price')
  assert.deepEqual([t.money.cost.host.amount, t.money.cost.host.estimated], [1500, true])
  assert.deepEqual([t.money.cost.other.amount, t.money.cost.other.estimated], [2000, true], 'host_pay is not counted as other cost')
  assert.equal(t.money.revenue, 6700)
  assert.equal(t.money.margin, 3200)
  assert.equal(t.money.estimated, true)
  assert.deepEqual([t.quality.parties, t.quality.solos, t.quality.groups], [3, 1, 2])
  assert.deepEqual(t.quality.noShow, [{ source: 'airbnb', pct: 33 }])

  // Once paid out, the real figure replaces the estimate.
  Object.assign(db.tables.ota_bookings.find((o: any) => o.id === 'o1'), { gross_amount: 3900, platform_fee: 600, payout_ref: 'PO-2' })
  night.host_fee_final = 1200
  const t2 = (await loadTonight(db as any, ID, NOW))!
  assert.deepEqual([t2.money.ota.find((o) => o.source === 'airbnb')!.net, t2.money.ota.find((o) => o.source === 'airbnb')!.estimated], [3300, false])
  assert.deepEqual([t2.money.cost.host.amount, t2.money.cost.host.estimated], [1200, false])
})

test('checklist: host, Van 2 host only when Van 2 runs, meet-up, guest group, every venue told', () => {
  const venues = [{ venue: 'Sing Sing', sentAt: null }, { venue: 'Havana', sentAt: '2026-12-09T12:00:00Z' }]
  let c = checklist({ host_assigned: 'Ice', meet_up_location: 'DOTF', whatsapp_group_link: null }, false, venues)
  assert.deepEqual(c.map((i) => [i.key, i.ok]), [['host', true], ['meetup', true], ['whatsapp', false], ['venues', false]])
  assert.match(c.find((i) => i.key === 'venues')!.detail!, /1 of 2 still to tell: Sing Sing/)
  c = checklist({ host_assigned: 'Ice', host_assigned_2: null, meet_up_location: 'DOTF', whatsapp_group_link: 'x' }, true, [{ venue: 'Havana', sentAt: 'x' }])
  assert.deepEqual(c.filter((i) => !i.ok).map((i) => i.key), ['host2'])
  assert.equal(checklist({ host_assigned: 'Ice', meet_up_location: 'x', whatsapp_group_link: 'x' }, false, []).find((i) => i.key === 'venues')!.ok, false, 'no route is not done')
})

test('venue messages: WhatsApp by default, LINE once chosen; mark told / undo; only route venues', async () => {
  let r = await call(route.GET, 'GET')
  assert.equal(r.status, 200)
  assert.deepEqual(r.json.venues.map((v: any) => [v.venue, v.channel, v.sentAt]), [['Sing Sing', 'whatsapp', null], ['Havana Social', 'whatsapp', null]])
  assert.match(r.json.venues[0].message, /Sing Sing.*\n6 guests coming — you're stop 1 of 2\.\nHost: Ice\./)
  assert.ok(r.json.venues[0].shareUrl.startsWith('https://wa.me/?text='))

  assert.equal((await call(route.POST, 'POST', { action: 'venue_channel', venue: 'Havana Social', channel: 'line' })).status, 200)
  assert.equal((await call(route.POST, 'POST', { action: 'venue_channel', venue: 'Havana Social', channel: 'sms' })).status, 400)
  r = await call(route.GET, 'GET')
  assert.ok(r.json.venues[1].shareUrl.startsWith('https://line.me/R/share?text='))
  assert.equal(r.json.venues[1].channel, 'line')

  assert.equal((await call(route.POST, 'POST', { action: 'venue_sent', venueKey: 'venue3' })).status, 400, 'not on the route')
  assert.equal((await call(route.POST, 'POST', { action: 'venue_sent', venueKey: 'venue2' })).status, 200)
  assert.equal(db.tables.venue_notices[0].channel, 'line', 'saved channel used')
  assert.equal(db.tables.venue_notices[0].sent_by, 'Guide')
  r = await call(route.GET, 'GET')
  assert.ok(r.json.venues[1].sentAt)
  assert.match(r.json.checklist.find((i: any) => i.key === 'venues').detail, /1 of 2 still to tell: Sing Sing/)
  await call(route.POST, 'POST', { action: 'venue_unsent', venueKey: 'venue2' })
  assert.equal(db.tables.venue_notices.length, 0)

  ;(globalThis as any).__admin = { userId: 'h', role: 'staff', email: null, displayName: 'Ice' }
  assert.equal((await call(route.GET, 'GET')).status, 403, 'owner / admin only')
})

test('share links encode the message', () => {
  assert.equal(shareUrl('line', 'a b\n&'), 'https://line.me/R/share?text=a%20b%0A%26')
  assert.equal(shareUrl('whatsapp', 'hi'), 'https://wa.me/?text=hi')
})

test('Mission Control: checklist to-do after 6 PM, clears when done; activity feed of the last 24 h', async () => {
  db.insertRow('ops_activity', { at: new Date(NOW.getTime() - 3600_000).toISOString(), source: 'bokun_sync', kind: 'van2_opened', summary: 'Van 2 opened for TGIF', event_id: ID })
  db.insertRow('ops_activity', { at: new Date(NOW.getTime() - 3 * 86400_000).toISOString(), source: 'bokun_sync', kind: 'imported', summary: 'old one' })
  let d = await buildMissionControl(db as any, NOW)
  const item = d.todo.find((t) => t.id === `check-${ID}`)!
  assert.equal(item.level, 'red')
  assert.equal(item.href, `/dashboard/tonight/${ID}`)
  assert.match(item.detail!, /Guest WhatsApp group live · Venues notified/)
  assert.deepEqual(d.activity.map((a) => a.summary), ['Van 2 opened for TGIF'])
  assert.equal(d.tonight[0].checklistLeft, 2)

  night.whatsapp_group_link = 'https://chat.whatsapp.com/x'
  db.insertRow('venue_notices', { event_id: ID, venue_key: 'venue1', venue: 'Sing Sing', channel: 'whatsapp', sent_at: NOW.toISOString() })
  db.insertRow('venue_notices', { event_id: ID, venue_key: 'venue2', venue: 'Havana Social', channel: 'line', sent_at: NOW.toISOString() })
  d = await buildMissionControl(db as any, NOW)
  assert.ok(!d.todo.some((t) => t.id === `check-${ID}`), 'all done: cleared')
})
