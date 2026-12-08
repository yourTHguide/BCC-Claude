import type { SupabaseClient } from '@supabase/supabase-js'
import { bangkokNow } from '@/lib/bookingAvailability'
import { cancelBooking, rescheduleBooking, seatsTaken } from '@/lib/bookingActions'
import { moveDates, nightOn, proposeDate } from '@/lib/bookingOptions'
import { creditExpiry, ensureGuest, logActivity } from '@/lib/guests'
import { formatEventDateLong } from '@/lib/dates'
import { sendEmail } from '@/lib/sendEmail'
import { resendFromHeader, brandFor } from '@/lib/storefrontBrand'
import { getAppUrl } from '@/lib/appUrl'
import { generateOptionsEmail, optionsEmailSubject } from '@/emails/booking-options'
import { checkVans } from '@/lib/bokun/live'
import { formatBookingReference } from '@/lib/bookingReference'

// One "Change booking" panel for website AND OTA bookings (ops Phase 4,
// owner decisions 8–9 Dec 2026). Four options:
//   1. Cancel with refund   website: Stripe refund (manual if no card payment)
//                           OTA: marked "refund owed on the platform"; stays on
//                           Mission Control until marked done
//   2. Move to a date I pick  website: moved + email. OTA: moved; reports show
//                           the real night and the Bókun sync won't move it back
//   3. Propose a date       website: guest gets a link to accept. OTA: a
//                           message to paste in the platform inbox
//   4. Save as credit       website only (OTA money stays with the platform)
// Same-day rule: from 7 PM on the night (or after it), refunds are locked —
// same-day cancellations are non-refundable. The owner can override.

export type BookingTable = 'bookings' | 'ota_bookings'
export const LOCK_TIME = '19:00:00'
const GONE = ['refunded', 'didnt_happen_refund_owed']
const SOURCE: Record<string, string> = { airbnb: 'Airbnb', getyourguide: 'GetYourGuide', viator: 'Viator', klook: 'Klook', direct: 'Direct' }
const stamp = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date())
const note = (old: string | null | undefined, line: string) => (old ? `${old} | ${stamp()}: ${line}` : `${stamp()}: ${line}`)
const first = (name?: string | null) => (name ?? '').trim().split(/\s+/)[0] || 'there'

/** Refunds are locked from 7 PM on the night (and for past nights). */
export function refundLocked(eventDate: string, now = new Date()): boolean {
  const { date, time } = bangkokNow(now)
  return eventDate < date || (eventDate === date && time >= LOCK_TIME)
}

async function load(db: SupabaseClient, table: BookingTable, id: string) {
  const { data } = await db.from(table).select('*').eq('id', id).maybeSingle()
  return data as any
}

async function nightFor(db: SupabaseClient, b: any) {
  if (b.event_id) {
    const { data } = await db.from('event_dates').select('id, event_date, night_slug, night_name').eq('id', b.event_id).maybeSingle()
    if (data) return data as any
  }
  const { data } = await db.from('event_dates').select('id, event_date, night_slug, night_name').eq('event_date', b.event_date).eq('night_slug', b.night_slug).maybeSingle()
  return data as any
}

/** What the panel shows: the booking, what's allowed, and the nights it can move to. */
export async function loadChange(db: SupabaseClient, table: BookingTable, id: string, now = new Date()) {
  const b = await load(db, table, id)
  if (!b) return null
  const night = await nightFor(db, b)
  const ota = table === 'ota_bookings'
  const active = ota ? !GONE.includes(b.booking_status ?? '') : b.status === 'confirmed'
  const quantity = b.quantity ?? 1
  const dates = active ? await moveDates(db, night?.id ?? '', quantity) : []
  const { data: open } = ota ? { data: null } : await db.from('booking_options').select('id, reason, status, proposed_event_id, sent_at').eq('booking_id', id).in('status', ['sent', 'chosen']).maybeSingle()
  return {
    table, id,
    booking: {
      guestName: b.guest_name || 'Guest', email: b.guest_email ?? null, quantity, paid: Number(b.total_paid ?? 0),
      source: ota ? b.source : 'website', sourceLabel: ota ? (SOURCE[b.source] ?? b.source) : 'Website',
      code: ota ? b.booking_ref ?? null : formatBookingReference('bangkok-club-crawl', b.id),
      eventDate: b.event_date, nightName: night?.night_name ?? b.night_name ?? b.night_slug, eventId: night?.id ?? null,
      status: ota ? b.booking_status ?? 'booked' : b.booking_status ?? b.status, bookedFor: b.booked_for_date ?? null,
      hasCard: !ota && !!b.stripe_payment_id,
    },
    active,
    refundOwed: ota && b.booking_status === 'didnt_happen_refund_owed',
    refundLocked: refundLocked(b.event_date, now),
    canCredit: !ota && active && Number(b.total_paid ?? 0) > 0,
    openOption: open ?? null,
    dates,
  }
}

type Result = { status: number; error?: string; [k: string]: any }
const bad = (status: number, error: string): Result => ({ status, error })

async function targetNight(db: SupabaseClient, input: { targetEventId?: string | null; targetDate?: string | null }) {
  if (input.targetEventId) return input.targetEventId
  if (input.targetDate) return nightOn(db, input.targetDate)
  return null
}

// 1. Cancel with refund.
export async function refund(db: SupabaseClient, table: BookingTable, id: string, opts: { override?: boolean; message?: string | null; by: string }, now = new Date()): Promise<Result> {
  const b = await load(db, table, id)
  if (!b) return bad(404, 'Booking not found.')
  if (refundLocked(b.event_date, now) && !opts.override) return bad(409, 'Same-day rule: from 7 PM on the night, cancellations are non-refundable. Tick "Override" to refund anyway.')
  if (table === 'bookings') {
    const r = await cancelBooking(db as any, { bookingId: id, refundMode: b.stripe_payment_id ? 'stripe' : 'manual', refundNote: b.stripe_payment_id ? null : 'to send by hand', message: opts.message ?? null })
    if (r.status !== 200) return bad(r.status, r.body.error)
    await logActivity(db, b.guest_id, 'refunded', id, { amount: b.total_paid, by: opts.by, override: !!opts.override || undefined })
    return { status: 200, ok: true, refundMode: r.body.refundMode, email: r.body.email }
  }
  if (GONE.includes(b.booking_status ?? '')) return bad(409, 'This booking is already refunded or waiting for its refund.')
  const { error } = await db.from('ota_bookings').update({ booking_status: 'didnt_happen_refund_owed', notes: note(b.notes, `Refund owed on ${SOURCE[b.source] ?? b.source} (by ${opts.by})`) }).eq('id', id)
  if (error) return bad(500, 'Could not save.')
  await logActivity(db, b.guest_id, 'refund_owed', null, { ota: id, source: b.source, by: opts.by })
  return { status: 200, ok: true, todo: `Refund ${b.guest_name || 'the guest'} on ${SOURCE[b.source] ?? b.source}, then tap Refund done.` }
}

// OTA: the platform refund was done.
export async function refundDone(db: SupabaseClient, id: string, by: string): Promise<Result> {
  const b = await load(db, 'ota_bookings', id)
  if (!b) return bad(404, 'Booking not found.')
  if (b.booking_status !== 'didnt_happen_refund_owed') return bad(409, 'No refund is waiting on this booking.')
  const { error } = await db.from('ota_bookings').update({ booking_status: 'refunded', notes: note(b.notes, `Refunded on the platform (by ${by})`) }).eq('id', id)
  if (error) return bad(500, 'Could not save.')
  await logActivity(db, b.guest_id, 'refunded', null, { ota: id, by })
  return { status: 200, ok: true }
}

// 2. Move to a night the owner picks (the guest already agreed).
export async function moveNow(db: SupabaseClient, table: BookingTable, id: string, input: { targetEventId?: string | null; targetDate?: string | null; message?: string | null; force?: boolean; by: string }): Promise<Result> {
  const b = await load(db, table, id)
  if (!b) return bad(404, 'Booking not found.')
  const targetId = await targetNight(db, input)
  if (!targetId) return bad(400, 'Choose the night to move them to.')
  if (table === 'bookings') {
    const r = await rescheduleBooking(db as any, { bookingId: id, newEventId: targetId, message: input.message ?? null, force: input.force })
    if (r.status !== 200) return { status: r.status, error: r.body.error, overCapacity: r.body.overCapacity }
    await logActivity(db, b.guest_id, 'moved', id, { from: b.event_date, to: r.body.eventDate, by: input.by })
    await checkVans(db, targetId, 'vans').catch(() => [])
    return { status: 200, ok: true, eventDate: r.body.eventDate, email: r.body.email }
  }
  if (GONE.includes(b.booking_status ?? '')) return bad(409, 'This booking was refunded.')
  const { data: t } = await db.from('event_dates').select('id, event_date, night_slug, night_name, capacity').eq('id', targetId).maybeSingle()
  const target = t as any
  if (!target) return bad(404, 'Night not found.')
  if (target.event_date === b.event_date && target.night_slug === b.night_slug) return bad(400, 'That’s the night they’re already on.')
  if (target.capacity != null && !input.force) {
    const left = target.capacity - (await seatsTaken(db as any, target))
    if ((b.quantity ?? 1) > left) return { status: 409, error: `Only ${Math.max(left, 0)} seat${left === 1 ? '' : 's'} left on ${target.night_name} (${target.event_date}).`, overCapacity: true }
  }
  const { error } = await db.from('ota_bookings').update({
    event_date: target.event_date, night_slug: target.night_slug, booking_status: 'rescheduled', booked_for_date: b.booked_for_date ?? b.event_date,
    notes: note(b.notes, `Moved from ${b.event_date} to ${target.event_date} (${target.night_name}) by ${input.by} — change it on ${SOURCE[b.source] ?? b.source} too`),
  }).eq('id', id)
  if (error) return bad(500, 'Could not save.')
  await logActivity(db, b.guest_id, 'moved', null, { ota: id, from: b.event_date, to: target.event_date, by: input.by })
  await checkVans(db, target.id, 'vans').catch(() => [])
  return { status: 200, ok: true, eventDate: target.event_date, platformTodo: `Change the date on ${SOURCE[b.source] ?? b.source} too, so the platform matches.` }
}

/** OTA: the message to paste in the platform inbox. */
export function otaProposalMessage(o: { guestName: string; quantity: number; fromDate: string; toDate: string; toNight: string; message?: string | null }) {
  const both = o.quantity === 2 ? 'you both' : o.quantity > 2 ? 'your group' : 'you'
  return [
    `Hi ${first(o.guestName)}! We’re sorry — we need to move your Bangkok Club Crawl on ${formatEventDateLong(o.fromDate)}.`,
    `Can we move ${both} to ${formatEventDateLong(o.toDate)} (${o.toNight}), same meeting time?`,
    o.message?.trim() ? o.message.trim() : '',
    'Just reply yes and we’ll change it for you. If the new date doesn’t work, tell us and we’ll find another or refund you in full.',
  ].filter(Boolean).join('\n\n')
}

// 3. Propose a night: website → the guest's own link; OTA → a message to paste.
export async function propose(db: SupabaseClient, table: BookingTable, id: string, input: { targetEventId?: string | null; targetDate?: string | null; message?: string | null; by: string }): Promise<Result> {
  const b = await load(db, table, id)
  if (!b) return bad(404, 'Booking not found.')
  if (table === 'bookings') {
    const targetId = await targetNight(db, input)
    if (!targetId) return bad(400, 'Choose the night to propose.')
    const r: any = await proposeDate(db, { bookingId: id, targetEventId: targetId, message: input.message ?? null })
    if (r.status !== 200) return bad(r.status, r.error)
    return { status: 200, ok: true, email: r.email, link: r.link }
  }
  let toDate = input.targetDate ?? null
  let toNight = 'Bangkok Club Crawl'
  if (input.targetEventId) {
    const { data } = await db.from('event_dates').select('event_date, night_name').eq('id', input.targetEventId).maybeSingle()
    if (!data) return bad(404, 'Night not found.')
    toDate = (data as any).event_date; toNight = (data as any).night_name
  }
  if (!toDate) return bad(400, 'Choose the night to propose.')
  const text = otaProposalMessage({ guestName: b.guest_name, quantity: b.quantity ?? 1, fromDate: b.event_date, toDate, toNight, message: input.message })
  await db.from('ota_bookings').update({ notes: note(b.notes, `Proposed ${toDate} via ${SOURCE[b.source] ?? b.source} inbox (by ${input.by})`) }).eq('id', id)
  return { status: 200, ok: true, platformMessage: text, platform: SOURCE[b.source] ?? b.source }
}

// 4. Save as credit (website only): booking cancelled, money kept as credit for 12 months.
export async function credit(db: SupabaseClient, table: BookingTable, id: string, by: string): Promise<Result> {
  if (table !== 'bookings') return bad(409, 'Credit is for website bookings only — the money for OTA bookings stays with the platform.')
  const b = await load(db, 'bookings', id)
  if (!b) return bad(404, 'Booking not found.')
  if (b.status !== 'confirmed') return bad(409, 'This booking isn’t active.')
  const amount = Math.round(Number(b.total_paid ?? 0))
  if (amount <= 0) return bad(409, 'Nothing was paid, so there is no credit to keep.')
  const guestId = b.guest_id ?? (await ensureGuest(db, { email: b.guest_email, name: b.guest_name, phone: b.guest_phone }))
  if (!guestId) return bad(409, 'This booking has no guest email, so credit can’t be kept. Refund or move it instead.')
  const r = await cancelBooking(db as any, { bookingId: id, refundMode: 'none', notify: false })
  if (r.status !== 200) return bad(r.status, r.body.error)
  if (!b.guest_id) await db.from('bookings').update({ guest_id: guestId }).eq('id', id)
  const expires = creditExpiry()
  const { error } = await db.from('guest_credits').insert({ guest_id: guestId, amount, reason: 'owner_change', source_booking_id: id, expires_at: expires.toISOString() })
  if (error) return bad(500, 'Booking cancelled, but the credit could not be saved — add it by hand.')
  await logActivity(db, guestId, 'credited', id, { amount, expires: expires.toISOString().slice(0, 10), by })
  let email: 'sent' | 'no_email' | 'failed' = 'no_email'
  if (b.guest_email) {
    const dateLabel = formatEventDateLong(b.event_date)
    const html = generateOptionsEmail({
      kind: 'credited', reason: 'date_proposal', guestName: b.guest_name, nightName: b.night_name, dateLabel, quantity: b.quantity ?? 1,
      totalPaid: amount, link: `${getAppUrl('bcc')}/account`, creditExpires: formatEventDateLong(expires.toISOString().slice(0, 10)), noReply: false,
    })
    const { error: mailErr } = await sendEmail({ from: resendFromHeader('bcc'), to: b.guest_email, reply_to: brandFor('bcc').supportEmail, subject: optionsEmailSubject({ kind: 'credited', nightName: b.night_name, dateLabel, reason: 'date_proposal' }), html })
    email = mailErr ? 'failed' : 'sent'
  }
  return { status: 200, ok: true, amount, email }
}
