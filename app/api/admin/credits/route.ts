import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/admin-auth'
import { getServiceSupabase } from '@/lib/supabase'
import { stripe } from '@/lib/stripe'
import { logActivity } from '@/lib/guests'
import { cheaperNightCredit, paidUpgrades, refundUpgrade, type PaidUpgrade } from '@/lib/upgradeSeats'

export const dynamic = 'force-dynamic'

// Owner: refund what's left of a guest's credit to the card it came from
// (credit is refundable on request until used). POST { creditId }.
export async function POST(req: NextRequest) {
  const auth = await requireRole(['owner', 'admin'])
  if ('response' in auth) return auth.response
  const db = getServiceSupabase()
  const body = await req.json().catch(() => ({}))
  const { data: row } = await db.from('guest_credits').select('*').eq('id', String(body.creditId ?? '')).maybeSingle()
  const c = row as any
  if (!c) return NextResponse.json({ error: 'Credit not found.' }, { status: 404 })
  if (c.status !== 'active') return NextResponse.json({ error: `This credit is already ${c.status}.` }, { status: 409 })
  if (c.hold_until && Date.parse(c.hold_until) > Date.now()) return NextResponse.json({ error: 'The guest is using this credit at checkout right now. Try again in 30 minutes.' }, { status: 409 })
  const left = c.amount - c.used_amount
  const { data: src } = c.source_booking_id ? await db.from('bookings').select('stripe_payment_id, total_paid').eq('id', c.source_booking_id).maybeSingle() : { data: null }
  const pi = (src as any)?.stripe_payment_id
  if (!pi) return NextResponse.json({ error: 'No card payment on file for this credit — refund it manually.' }, { status: 409 })
  // Credit from a booking with a second payment (moved to a dearer night) goes
  // back to both: the first payment up to its amount, then the extra ones.
  let extra: PaidUpgrade[]
  let kept = 0
  try { extra = await paidUpgrades(db, c.source_booking_id); kept = extra.length ? await cheaperNightCredit(db, c.source_booking_id) : 0 } catch { return NextResponse.json({ error: 'Could not check the payments. Try again.' }, { status: 500 }) }
  if (kept > 0) return NextResponse.json({ error: `This guest changed price more than once, so refund ฿${left} by hand in Stripe.` }, { status: 409 })
  const firstPaid = Number((src as any).total_paid ?? 0) - extra.reduce((s, u) => s + u.amount_thb, 0)
  const fromFirst = extra.length ? Math.min(left, firstPaid) : left
  // Claim first so two clicks can't refund twice.
  const { data: claimed } = await db.from('guest_credits').update({ status: 'refunded', resolved_at: new Date().toISOString() }).eq('id', c.id).eq('status', 'active').select('id')
  if (!claimed?.length) return NextResponse.json({ error: 'Already settled.' }, { status: 409 })
  try {
    const refund = await stripe.refunds.create({ payment_intent: pi, amount: fromFirst * 100 })
    let rest = left - fromFirst
    for (const u of extra) {
      if (rest <= 0) break
      const part = Math.min(rest, u.amount_thb)
      try { await refundUpgrade(db, u, part) } catch (e) {
        console.error('credit refund: extra payment failed', u.id, e)
        await db.from('guest_credits').update({ note: `฿${fromFirst} refunded; ฿${rest} NOT refunded (${u.stripe_payment_id})` }).eq('id', c.id)
        return NextResponse.json({ error: `฿${left - rest} was refunded, but ฿${rest} wasn’t. Refund ${u.stripe_payment_id} in Stripe.` }, { status: 502 })
      }
      rest -= part
    }
    await db.from('guest_credits').update({ note: [c.note, `refunded ฿${left} (${refund.id}) by ${auth.admin.email ?? auth.admin.userId}`].filter(Boolean).join('; ') }).eq('id', c.id)
    await logActivity(db, c.guest_id, 'credit_refunded', c.source_booking_id, { amount: left, refundId: refund.id })
    return NextResponse.json({ ok: true, amount: left })
  } catch (err: any) {
    await db.from('guest_credits').update({ status: 'active', resolved_at: null }).eq('id', c.id)
    console.error('credit refund failed', err)
    return NextResponse.json({ error: `Stripe refund failed: ${err?.message ?? 'unknown error'}` }, { status: 502 })
  }
}
