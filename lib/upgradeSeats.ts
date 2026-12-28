import { stripe } from '@/lib/stripe'

// Small helpers for "Move and charge the difference" that other booking code
// needs (cancel, reschedule, refunds). The flow itself: lib/upgrades.ts.
type Db = any

/** Close a booking's open request (cancelled, moved another way, or withdrawn). */
export async function closeOpenUpgrade(db: Db, bookingId: string, status: 'cancelled' | 'declined' = 'cancelled'): Promise<boolean> {
  const { data, error } = await db.from('booking_upgrades').update({ status }).eq('booking_id', bookingId).eq('status', 'open').select('id, stripe_session_id')
  if (error) { console.error('closeOpenUpgrade failed', error); return false }
  for (const u of (data ?? []) as any[]) {
    // If the guest has the payment page open, close it. If they still manage
    // to pay, the webhook refunds it (lib/upgrades.ts).
    if (u.stripe_session_id) await stripe.checkout.sessions.expire(u.stripe_session_id).catch(() => null)
  }
  return !!data?.length
}

export interface PaidUpgrade { id: string; amount_thb: number; stripe_payment_id: string }
/** Extra payments on a booking that haven't been refunded. Throws if they can't be read. */
export async function paidUpgrades(db: Db, bookingId: string): Promise<PaidUpgrade[]> {
  const { data, error } = await db.from('booking_upgrades').select('id, amount_thb, stripe_payment_id, refunded_at').eq('booking_id', bookingId).eq('status', 'paid')
  if (error) throw error
  return ((data ?? []) as any[]).filter((u) => u.stripe_payment_id && !u.refunded_at)
}

/** Credit given back when a guest moved to a cheaper night (guest_credits.reason). */
export const CHEAPER_NIGHT = 'cheaper_night'
/** How much of a booking's card money was turned into such credit. Throws if it can't be read. */
export async function cheaperNightCredit(db: Db, bookingId: string): Promise<number> {
  const { data, error } = await db.from('guest_credits').select('amount').eq('source_booking_id', bookingId).eq('reason', CHEAPER_NIGHT)
  if (error) throw error
  return ((data ?? []) as any[]).reduce((s, c) => s + Number(c.amount), 0)
}

/** Refund one extra payment (all of it, or part). */
export async function refundUpgrade(db: Db, u: PaidUpgrade, amount?: number): Promise<string> {
  const r = await stripe.refunds.create(
    { payment_intent: u.stripe_payment_id, ...(amount != null && amount < u.amount_thb ? { amount: amount * 100 } : {}) },
    { idempotencyKey: `upgrade-refund-${u.id}-${amount ?? 'full'}` },
  )
  const { error } = await db.from('booking_upgrades').update({ refunded_at: new Date().toISOString() }).eq('id', u.id)
  if (error) console.error('refundUpgrade: refunded but not marked', u.id, error)
  return r.id
}
