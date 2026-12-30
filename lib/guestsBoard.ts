import type { SupabaseClient } from '@supabase/supabase-js'
import { peopleHere } from '@/lib/arrivals'
import { attachContacts } from '@/lib/guestContact'
import { bangkokToday, nightOn, personLines, waLink, waMessage } from '@/lib/nightJoin'

// Guests page (owner, 30 Dec 2026): one list per night, one next step each.
//  • Website guests: we already have email and phone → they need the meet-up
//    email, never online check-in.
//  • OTA guests: online check-in (/night) is how we get their contact → remind,
//    then send the group link on WhatsApp.
export type Step = 'email' | 'remind' | 'send' | 'done'
export const CHECKIN_URL = 'https://www.bkkclubcrawl.com/night'
const GONE = ['refunded', 'didnt_happen_refund_owed']

const longDate = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
export function remindMessage(name: string, nightName: string, date: string, today: string) {
  const first = String(name).trim().split(/\s+/)[0] || 'there'
  return `Hi ${first}! 🎉 This is Bangkok Club Crawl. You’re booked for ${nightName} ${date === today ? 'tonight' : `on ${longDate(date)}`}.\n\nPlease check in online to get the WhatsApp group and meeting point:\n${CHECKIN_URL}\n\nUse the name on your booking 😊`
}

export async function guestsBoard(db: SupabaseClient, date: string, now = new Date()) {
  const today = bangkokToday(now)
  const n = await nightOn(db, date, null)
  const lines = await personLines(db, date, n)
  const night = n ? { id: n.id, name: n.night_name, groupLink: n.whatsapp_group_link ?? null, meetUp: n.meet_up_location ?? null, confirmed: n.operation_verdict === 'Operation Confirmed', isOpen: !!n.is_open, capacity: n.capacity ?? null } : null
  if (!night) return { date, today, night, rows: [], unknown: lines.filter((p) => p.status === 'pending'), extra: [], cancelled: [], candidates: [], counts: { bookings: 0, guests: 0, arrived: 0 } }

  const [web, ota] = await Promise.all([
    db.from('bookings').select('*').eq('event_date', date).eq('night_slug', n.night_slug).eq('status', 'confirmed'),
    db.from('ota_bookings').select('*').eq('event_date', date).eq('night_slug', n.night_slug),
  ])
  if (web.error || ota.error) throw web.error ?? ota.error
  const w = ((web.data ?? []) as any[]).filter((b) => !b.is_test && !GONE.includes(b.booking_status ?? ''))
  const o = ((ota.data ?? []) as any[]).filter((b) => !GONE.includes(b.booking_status ?? ''))
  await attachContacts(db, w, o)

  // Guests matched straight to Bókun, before the booking reached the dashboard.
  const viaBokun = lines.filter((p) => p.matchKind === 'bokun' && p.bokunId)
  const otaOf = new Map<string, string>()
  if (viaBokun.length) {
    const { data } = await db.from('bokun_bookings').select('bokun_booking_id, platform_code, bokun_code').in('bokun_booking_id', viaBokun.map((p) => p.bokunId))
    const byRef = new Map(o.map((b) => [String(b.booking_ref ?? '').trim().toUpperCase(), b.id]))
    for (const k of (data ?? []) as any[]) for (const c of [k.platform_code, k.bokun_code]) {
      const id = c && byRef.get(String(c).trim().toUpperCase())
      if (id) otaOf.set(String(k.bokun_booking_id), id)
    }
  }
  const bookingOf = (p: any) => (p.matchKind === 'bokun' ? otaOf.get(String(p.bokunId)) : ['bookings', 'ota_bookings'].includes(p.matchKind) ? p.bookingId : null)
  const matched = lines.filter((p) => p.status === 'matched')
  const known = new Set([...w, ...o].map((b) => String(b.id)))

  const row = (b: any, table: 'bookings' | 'ota_bookings') => {
    const people = matched.filter((p) => !p.cancelled && String(bookingOf(p)) === String(b.id))
    const site = table === 'bookings'
    const phone = b.contact?.whatsapp ?? null
    const step: Step = site ? (b.meetup_sent_at || people.some((p) => p.sentAt || p.joinedAt) ? 'done' : 'email')
      : !people.length ? 'remind' : people.some((p) => !p.sentAt && !p.joinedAt) ? 'send' : 'done'
    const message = site ? null : remindMessage(b.guest_name ?? '', night.name, date, today)
    return {
      table, id: b.id, name: b.guest_name || b.guest_email || 'Guest', quantity: b.quantity ?? 1, source: site ? 'website' : b.source,
      email: b.contact?.email ?? null, phone, emailSentAt: b.meetup_sent_at ?? null, people, step,
      remind: step === 'remind' ? { text: message, url: phone ? waLink(phone, message!) : null } : null,
      // Website guest without an email: send the group link on WhatsApp.
      waUrl: site && !b.guest_email && phone && night.groupLink ? waLink(phone, waMessage(b.guest_name ?? '', night.groupLink, date, night.name, now)) : null,
      attendance: b.attendance_status ?? 'expected', arrived: peopleHere(b),
    }
  }
  const order: Step[] = ['email', 'send', 'remind', 'done']
  const rows = [...w.map((b) => row(b, 'bookings')), ...o.map((b) => row(b, 'ota_bookings'))]
    .sort((a, b) => order.indexOf(a.step) - order.indexOf(b.step) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
  return {
    date, today, night, rows,
    unknown: lines.filter((p) => p.status === 'pending'),
    // Matched by hand with no booking listed.
    extra: matched.filter((p) => !p.cancelled && !known.has(String(bookingOf(p)))),
    cancelled: matched.filter((p) => p.cancelled),
    candidates: rows.map((r) => ({ kind: r.table, id: r.id, name: r.name })),
    counts: { bookings: rows.length, guests: rows.reduce((s, r) => s + r.quantity, 0), arrived: rows.reduce((s, r) => s + r.arrived, 0) },
  }
}
