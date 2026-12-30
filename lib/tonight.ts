import { noEmoji } from '@/lib/noEmoji'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDaysISO } from '@/lib/dates'
import { bangkokNow } from '@/lib/bookingAvailability'
import { allVanParties, loadVanNight } from '@/lib/vanData'
import type { VanStatus } from '@/lib/vans'
import { hostLabel, nightHosts, vanHost, type NightHostCols } from '@/lib/nightHosts'
import { routeStops } from '@/lib/hostReports'

// Tonight page (ops Phase 3, owner decisions 8 Dec 2026): everything for the
// 7 PM go / no-go and the 8 PM deadline on one screen.
//   7 PM: seats and vans, money (website paid + OTA estimated, because OTA
//         payouts arrive at month end), night cost estimate, group quality.
//   8 PM: host(s), meet-up, guest WhatsApp group, every venue told — by its
//         own WhatsApp or LINE group, with the message written for you.
// Estimates are marked est. and come from past payouts and past nights.

export type Channel = 'whatsapp' | 'line'
export const CHANNELS: Channel[] = ['whatsapp', 'line']
const HISTORY_DAYS = 120
const GONE = ['refunded', 'didnt_happen_refund_owed']

export interface ChecklistItem { key: string; label: string; ok: boolean; detail?: string }
export interface VenueNotice { key: string; venue: string; channel: Channel; sentAt: string | null; message: string; shareUrl: string }

const round = (n: number) => Math.round(n)

/** Share link that opens the app with the message ready; you pick the venue's group. */
export function shareUrl(channel: Channel, text: string): string {
  const t = encodeURIComponent(channel === 'line' ? text : noEmoji(text))
  return channel === 'line' ? `https://line.me/R/share?text=${t}` : `https://wa.me/?text=${t}`
}

export function venueMessage(o: { venue: string; nightName: string; dateLabel: string; guests: number; stop: number; stops: number; host: string | null }): string {
  return [
    `Hi ${o.venue} 👋 Bangkok Club Crawl tonight (${o.dateLabel}).`,
    `${o.guests} guest${o.guests === 1 ? '' : 's'} coming — you're stop ${o.stop} of ${o.stops}.`,
    o.host ? `Host: ${o.host}.` : '',
    'Thank you! 🙏',
  ].filter(Boolean).join('\n')
}

/** What's still missing for the 8 PM deadline. */
export function checklist(n: NightHostCols & { meet_up_location?: string | null; whatsapp_group_link?: string | null },
  vansNeedingHost: number[], venues: { venue: string; sentAt: string | null }[]): ChecklistItem[] {
  const items: ChecklistItem[] = [
    { key: 'host', label: 'Host assigned', ok: !!n.host_assigned?.trim(), detail: n.host_assigned ?? undefined },
  ]
  for (const van of vansNeedingHost) {
    const h = vanHost(n, van)
    items.push({ key: `host${van}`, label: `Van ${van} host assigned`, ok: !!h, detail: h ?? undefined })
  }
  items.push(
    { key: 'meetup', label: 'Meet-up point set', ok: !!n.meet_up_location?.trim(), detail: n.meet_up_location ?? undefined },
    { key: 'whatsapp', label: 'Guest WhatsApp group live', ok: !!n.whatsapp_group_link?.trim() },
  )
  const left = venues.filter((v) => !v.sentAt)
  items.push({
    key: 'venues', label: 'Venues notified', ok: venues.length > 0 && left.length === 0,
    detail: !venues.length ? 'No route set' : left.length ? `${left.length} of ${venues.length} still to tell: ${left.map((v) => v.venue).join(', ')}` : `All ${venues.length}`,
  })
  return items
}

/** OTA money per guest, per platform, from past payouts: (gross − platform fee) / guests. */
export async function otaNetPerGuest(db: SupabaseClient, today: string) {
  const { data } = await db.from('ota_bookings').select('source, quantity, gross_amount, platform_fee, total_paid, payout_ref, booking_status, event_date')
    .gte('event_date', addDaysISO(today, -HISTORY_DAYS)).lt('event_date', today)
  const paid = new Map<string, { net: number; guests: number }>()
  const listed = new Map<string, { net: number; guests: number }>()
  for (const o of (data ?? []) as any[]) {
    const q = o.quantity ?? 0
    if (!q || GONE.includes(o.booking_status ?? '')) continue
    if (o.payout_ref && o.gross_amount != null) {
      const x = paid.get(o.source) ?? { net: 0, guests: 0 }
      x.net += Number(o.gross_amount) - Number(o.platform_fee ?? 0); x.guests += q
      paid.set(o.source, x)
    } else if (o.total_paid) {
      const x = listed.get(o.source) ?? { net: 0, guests: 0 }
      x.net += Number(o.total_paid); x.guests += q
      listed.set(o.source, x)
    }
  }
  const out = new Map<string, { perGuest: number; basis: 'payouts' | 'booking price' }>()
  for (const [s, x] of Array.from(listed.entries())) if (x.guests) out.set(s, { perGuest: x.net / x.guests, basis: 'booking price' })
  for (const [s, x] of Array.from(paid.entries())) if (x.guests) out.set(s, { perGuest: x.net / x.guests, basis: 'payouts' })
  return out
}

/** No-show share per source over past nights (people, not bookings). */
async function noShowRates(db: SupabaseClient, today: string) {
  const from = addDaysISO(today, -HISTORY_DAYS)
  const [{ data: ota }, { data: web }] = await Promise.all([
    db.from('ota_bookings').select('source, quantity, attendance_status').gte('event_date', from).lt('event_date', today),
    db.from('bookings').select('quantity, attendance_status').gte('event_date', from).lt('event_date', today).eq('status', 'confirmed'),
  ])
  const acc = new Map<string, { no: number; all: number }>()
  const add = (s: string, q: number, a: string | null) => {
    if (a !== 'checked_in' && a !== 'no_show') return
    const x = acc.get(s) ?? { no: 0, all: 0 }
    x.all += q; if (a === 'no_show') x.no += q
    acc.set(s, x)
  }
  for (const o of (ota ?? []) as any[]) add(o.source, o.quantity ?? 0, o.attendance_status)
  for (const b of (web ?? []) as any[]) add('website', b.quantity ?? 0, b.attendance_status)
  const out = new Map<string, number>()
  for (const [s, x] of Array.from(acc.entries())) if (x.all >= 5) out.set(s, x.no / x.all)
  return out
}

/** A night's usual cost from past nights: average host fee per host, average other expenses. */
async function usualCost(db: SupabaseClient, today: string) {
  const from = addDaysISO(today, -HISTORY_DAYS)
  const [{ data: fees }, { data: ex }] = await Promise.all([
    db.from('event_dates').select('id, host_fee_final, host_assigned, host_assigned_2, extra_hosts').gte('event_date', from).lt('event_date', today).gt('host_fee_final', 0),
    db.from('expenses').select('event_date, night_slug, category, amount').gte('event_date', from).lt('event_date', today),
  ])
  const f = (fees ?? []) as any[]
  const perHost = f.length ? f.reduce((s, n) => s + Number(n.host_fee_final) / (nightHosts(n).length || 1), 0) / f.length : null
  const other = ((ex ?? []) as any[]).filter((e) => e.category !== 'host_pay')
  const nights = new Set(other.map((e) => `${e.event_date}|${e.night_slug}`)).size
  const otherPerNight = nights ? other.reduce((s, e) => s + Number(e.amount ?? 0), 0) / nights : null
  return { perHost, otherPerNight }
}

/** The 8 PM checklist alone (Mission Control, emails): no money or history reads. */
export async function nightChecklist(db: SupabaseClient, n: NightHostCols & { id: string; meet_up_location?: string | null; whatsapp_group_link?: string | null; venue_route?: any },
  vans: VanStatus | null) {
  const stops = routeStops(n.venue_route)
  const { data } = await db.from('venue_notices').select('venue_key, sent_at').eq('event_id', n.id)
  const sent = new Map(((data ?? []) as any[]).map((x) => [x.venue_key, x.sent_at]))
  return checklist(n, vansNeedingHost(vans), stops.map((s) => ({ venue: s.venue, sentAt: sent.get(s.key) ?? null })))
}

/** Vans 2–5 that will run with guests, so each needs its own host. */
export function vansNeedingHost(vans: VanStatus | null): number[] {
  return (vans?.vans ?? []).filter((v) => v.n >= 2 && v.guests > 0 && v.state !== 'closed').map((v) => v.n)
}

export async function loadTonight(db: SupabaseClient, eventId: string, now = new Date()) {
  const today = bangkokNow(now).date
  const v = await loadVanNight(db, eventId)
  if (!v) return null
  const { data: ev, error } = await db.from('event_dates')
    .select('id, event_date, night_slug, night_name, is_open, operation_verdict, host_assigned, host_assigned_2, extra_hosts, host_fee_final, meet_up_location, whatsapp_group_link, venue_route, van_count, van2_state')
    .eq('id', eventId).maybeSingle()
  if (error) throw error
  const n = ev as any
  const date: string = n.event_date

  // Guests and money.
  const [{ data: web }, { data: ota }, { data: exp }] = await Promise.all([
    db.from('bookings').select('quantity, total_paid, credit_used, booking_status').eq('event_date', date).eq('night_slug', n.night_slug).eq('status', 'confirmed'),
    db.from('ota_bookings').select('source, quantity, total_paid, gross_amount, platform_fee, payout_ref, booking_status').eq('event_date', date).eq('night_slug', n.night_slug),
    db.from('expenses').select('category, amount').eq('event_date', date).eq('night_slug', n.night_slug),
  ])
  const webRows = ((web ?? []) as any[]).filter((b) => !GONE.includes(b.booking_status ?? ''))
  const otaRows = ((ota ?? []) as any[]).filter((o) => !GONE.includes(o.booking_status ?? ''))
  const website = webRows.reduce((s, b) => s + Number(b.total_paid ?? 0) + Number(b.credit_used ?? 0), 0)
  const rates = await otaNetPerGuest(db, today)
  const bySource = new Map<string, { guests: number; net: number; estimated: boolean; basis: string }>()
  for (const o of otaRows) {
    const q = o.quantity ?? 0
    const x = bySource.get(o.source) ?? { guests: 0, net: 0, estimated: false, basis: '' }
    x.guests += q
    if (o.payout_ref && o.gross_amount != null) x.net += Number(o.gross_amount) - Number(o.platform_fee ?? 0)
    else {
      const r = rates.get(o.source)
      x.net += r ? r.perGuest * q : Number(o.total_paid ?? 0)
      x.estimated = true
      x.basis = r ? (r.basis === 'payouts' ? `past ${o.source} payouts, ฿${round(r.perGuest)}/guest` : `booking price, ฿${round(r.perGuest)}/guest`) : 'booking price'
    }
    bySource.set(o.source, x)
  }
  const otaLines = Array.from(bySource.entries()).map(([source, x]) => ({ source, guests: x.guests, net: round(x.net), estimated: x.estimated, basis: x.basis }))
  const otaNet = otaLines.reduce((s, l) => s + l.net, 0)

  const usual = await usualCost(db, today)
  // One host per van that runs (a closed newest van needs none).
  const hosts = v.vanCount - (v.status.newest?.state === 'closed' ? 1 : 0)
  const hostCost = n.host_fee_final != null && n.host_fee_final > 0 ? { amount: Number(n.host_fee_final), estimated: false } : { amount: round((usual.perHost ?? 0) * hosts), estimated: true }
  const booked = ((exp ?? []) as any[]).filter((e) => e.category !== 'host_pay')
  const otherCost = booked.length ? { amount: booked.reduce((s, e) => s + Number(e.amount ?? 0), 0), estimated: false } : { amount: round(usual.otherPerNight ?? 0), estimated: true }
  const revenue = round(website) + otaNet
  const cost = hostCost.amount + otherCost.amount

  // Group quality.
  const all = allVanParties(v)
  const parties = all.length
  const solos = all.filter((p) => p.quantity === 1).length
  const noShow = await noShowRates(db, today)
  const sources = Array.from(new Set(all.map((p: any) => p.source || 'website')))
  const noShowLines = sources.filter((s) => noShow.has(s)).map((s) => ({ source: s, pct: Math.round((noShow.get(s) ?? 0) * 100) }))
  const expectedNoShows = all.reduce((s, p: any) => s + p.quantity * (noShow.get(p.source || 'website') ?? 0), 0)

  // Venues and checklist.
  const stops = routeStops(n.venue_route)
  const [{ data: chans }, { data: notices }] = await Promise.all([
    stops.length ? db.from('venue_channels').select('venue, channel').in('venue', stops.map((s) => s.venue)) : Promise.resolve({ data: [] }),
    db.from('venue_notices').select('venue_key, channel, sent_at').eq('event_id', eventId),
  ])
  const chanBy = new Map(((chans ?? []) as any[]).map((c) => [c.venue, c.channel as Channel]))
  const sentBy = new Map(((notices ?? []) as any[]).map((x) => [x.venue_key, x]))
  const host = hostLabel(n)
  const dateLabel = new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  const venues: VenueNotice[] = stops.map((s, i) => {
    const channel = chanBy.get(s.venue) ?? 'whatsapp'
    const message = venueMessage({ venue: s.venue, nightName: n.night_name, dateLabel, guests: v.taken, stop: i + 1, stops: stops.length, host })
    return { key: s.key, venue: s.venue, channel, sentAt: sentBy.get(s.key)?.sent_at ?? null, message, shareUrl: shareUrl(channel, message) }
  })
  const items = checklist(n, vansNeedingHost(v.status), venues)

  return {
    today, night: { id: n.id, date, nightName: n.night_name, isOpen: n.is_open, verdict: n.operation_verdict, host, meetUp: n.meet_up_location, whatsapp: n.whatsapp_group_link },
    guests: v.taken, vans: v.status, advice: v.advice,
    money: {
      website: round(website), ota: otaLines, otaNet, revenue,
      cost: { host: hostCost, other: otherCost, total: cost },
      margin: revenue - cost, estimated: otaLines.some((l) => l.estimated) || hostCost.estimated || otherCost.estimated,
    },
    quality: { parties, solos, groups: parties - solos, noShow: noShowLines, expectedNoShows: Math.round(expectedNoShows * 10) / 10 },
    checklist: items, checklistDone: items.every((i) => i.ok), venues,
  }
}

export type Tonight = NonNullable<Awaited<ReturnType<typeof loadTonight>>>
