import type { SupabaseClient } from '@supabase/supabase-js'
import { loadBccInstancesByIds } from '@/lib/waitlist/bccInstances'
import { rescheduleBooking } from '@/lib/bookingActions'
import { CHEAPER_NIGHT } from '@/lib/upgradeSeats'
import { creditExpiry, ensureGuest, logActivity } from '@/lib/guests'
import { formatEventDateLong } from '@/lib/dates'
import { getAppUrl } from '@/lib/appUrl'
import { NO_GAP, priceGap, type Gap } from '@/lib/priceGap'

// Guest changes night at another price (lib/priceGap.ts): what it costs, and
// the move to a cheaper night with the rest kept as credit. Paying more for a
// dearer night: lib/upgrades.ts.
const paidOn = (b: any) => Number(b.total_paid ?? 0) + Number(b.credit_used ?? 0)

/** Adds `pay` / `credit` to each night a guest can pick. */
export async function withGaps<T extends { price: number | null }>(db: SupabaseClient, b: any, fromEventId: string | null, dates: T[]): Promise<(T & Gap)[]> {
  const from = fromEventId ? (await loadBccInstancesByIds(db, [fromEventId]))[0] : null
  return dates.map((d) => ({ ...d, ...priceGap({ fromPrice: from?.priceThb ?? null, toPrice: d.price, quantity: b.quantity ?? 1, paid: paidOn(b) }) }))
}

export async function gapTo(db: SupabaseClient, b: any, fromEventId: string | null, targetEventId: string): Promise<Gap> {
  const list = await loadBccInstancesByIds(db, [targetEventId, ...(fromEventId ? [fromEventId] : [])])
  const target = list.find((n) => n.id === targetEventId)
  if (!target) return NO_GAP
  return priceGap({ fromPrice: list.find((n) => n.id === fromEventId)?.priceThb ?? null, toPrice: target.priceThb, quantity: b.quantity ?? 1, paid: paidOn(b) })
}

/** Move now; `credit` (if any) comes off the booking and onto the guest's credit. */
export async function moveKeepingCredit(db: SupabaseClient, b: any, input: { targetEventId: string; credit: number; message: string; optionId?: string | null; guestId?: string | null }) {
  const credit = Math.round(input.credit)
  if (credit <= 0) return rescheduleBooking(db as any, { bookingId: b.id, newEventId: input.targetEventId, message: input.message })
  const guestId = input.guestId ?? b.guest_id ?? (await ensureGuest(db, { email: b.guest_email, name: b.guest_name, phone: b.guest_phone }))
  if (!guestId) return { status: 409, body: { error: 'This booking has no guest email, so the difference can’t be kept as credit.' } as Record<string, any> }
  const expires = creditExpiry()
  const r = await rescheduleBooking(db as any, {
    bookingId: b.id, newEventId: input.targetEventId,
    message: `${input.message}\n\nYour new night costs less, so we’ve kept ฿${credit.toLocaleString('en-US')} as credit for you. Use it for any night until ${formatEventDateLong(expires.toISOString().slice(0, 10))}: ${getAppUrl('bcc')}/account`,
  })
  if (r.status !== 200) return r
  // Compare-and-set on the old amounts, so two clicks can't both give credit.
  const card = Number(b.total_paid ?? 0), used = Number(b.credit_used ?? 0)
  const newCard = Math.max(0, card - credit), newUsed = Math.max(0, used - Math.max(0, credit - card))
  const { data: claimed, error } = await db.from('bookings')
    .update({ total_paid: newCard, credit_used: newUsed, price_per_person: Math.round((newCard + newUsed) / (b.quantity ?? 1)) })
    .eq('id', b.id).eq('total_paid', b.total_paid).select('id')
  if (error || !claimed?.length) { console.error('moveKeepingCredit: credit not given', b.id, credit, error); return { status: 200, body: { ...r.body, credit: 0, warning: `Moved, but ฿${credit} credit was not saved. Add it by hand.` } } }
  const { error: cErr } = await db.from('guest_credits').insert({ guest_id: guestId, amount: credit, reason: CHEAPER_NIGHT, source_booking_id: b.id, option_id: input.optionId ?? null, expires_at: expires.toISOString() })
  if (cErr) {
    console.error('moveKeepingCredit: credit insert failed', b.id, credit, cErr)
    await db.from('bookings').update({ total_paid: b.total_paid, credit_used: b.credit_used ?? 0, price_per_person: b.price_per_person ?? null }).eq('id', b.id)
    return { status: 200, body: { ...r.body, credit: 0, warning: `Moved, but ฿${credit} credit was not saved. Add it by hand.` } }
  }
  await logActivity(db, guestId, 'credited', b.id, { amount: credit, reason: CHEAPER_NIGHT, expires: expires.toISOString().slice(0, 10) })
  return { status: 200, body: { ...r.body, credit } }
}
