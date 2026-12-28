import { randomBytes } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { stripe } from '@/lib/stripe'
import { sendEmail } from '@/lib/sendEmail'
import { resendFromHeader, brandFor } from '@/lib/storefrontBrand'
import { getAppUrl } from '@/lib/appUrl'
import { formatEventDateLong } from '@/lib/dates'
import { rescheduleBooking, seatsTaken } from '@/lib/bookingActions'
import { isCancelledEvent, isPastBookingCutoff } from '@/lib/bookingAvailability'
import { closeOpenUpgrade } from '@/lib/upgradeSeats'
import { logActivity } from '@/lib/guests'
import { checkVans } from '@/lib/bokun/live'
import { generateUpgradeEmail, upgradeEmailSubject, deadlineLabel } from '@/emails/booking-upgrade'

// "Move and charge the difference" (owner, 28 Dec 2026). Website bookings only.
//   1. The owner picks a dearer night: the guest gets a link to pay the
//      difference by a deadline. Their seats are held on that night.
//   2. They pay on Stripe → the webhook moves the booking and adds the money.
//   3. No payment, "No thanks" or withdrawn → nothing changes, seats released.
// A payment that arrives when the move is no longer possible is refunded
// automatically and the owner is emailed.

export const MIN_CHARGE = 20 // card minimum, THB
const SESSION_MIN = 31       // Stripe's shortest checkout is 30 minutes
type Result = { status: number; error?: string; [k: string]: any }
const bad = (status: number, error: string, extra: object = {}): Result => ({ status, error, ...extra })
const baht = (n: number) => `฿${Math.round(n).toLocaleString('en-US')}`
export const upgradeLink = (token: string) => `${getAppUrl('bcc')}/upgrade/${token}`

const NIGHT = 'id, event_date, night_slug, night_name, capacity, price_override, start_time_override, operation_verdict, products ( id, slug, default_price, default_start_time )'
async function loadNight(db: SupabaseClient, id: string) {
  const { data } = await db.from('event_dates').select(NIGHT).eq('id', id).maybeSingle()
  const n = data as any
  if (!n) return null
  const p = Array.isArray(n.products) ? n.products[0] : n.products
  return { ...n, price: (n.price_override ?? p?.default_price ?? null) as number | null, startTime: (n.start_time_override ?? p?.default_start_time ?? null) as string | null, productSlug: p?.slug ?? null }
}
const started = (n: any, now: Date) => isPastBookingCutoff(n.event_date, n.startTime, n.productSlug, now)

async function tellOwner(subject: string, lines: string[], bookingId: string) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  try {
    const { error } = await sendEmail({
      from: `BCC Bookings <${process.env.RESEND_FROM}>`, to: process.env.ADMIN_NOTIFY_EMAIL!, subject,
      html: lines.map((l) => `<p>${esc(l)}</p>`).join('') + `<p><a href="${getAppUrl('bcc')}/dashboard/booking/bookings/${bookingId}">Open the booking →</a></p>`,
    })
    if (error) console.error('upgrade: owner email failed', error)
  } catch (e) { console.error('upgrade: owner email failed', e) }
}

export async function createUpgrade(db: SupabaseClient, input: { bookingId: string; targetEventId: string | null; deadline: unknown; message?: string | null; force?: boolean; by: string; amount?: number; quiet?: boolean; chooseUrl?: string | null }, now = new Date()): Promise<Result> {
  const { data: bk } = await db.from('bookings').select('*').eq('id', input.bookingId).maybeSingle()
  const b = bk as any
  if (!b) return bad(404, 'Booking not found.')
  if (b.status !== 'confirmed') return bad(409, 'This booking isn’t active.')
  if (!input.targetEventId) return bad(400, 'Choose a night that’s already on the calendar.')
  if (!b.event_id) return bad(409, 'This older booking isn’t linked to a night. Use Move instead.')
  if (b.event_id === input.targetEventId) return bad(400, 'That’s the night they’re already on.')
  const [from, target] = await Promise.all([loadNight(db, b.event_id), loadNight(db, input.targetEventId)])
  if (!from || !target) return bad(404, 'Night not found.')
  if (isCancelledEvent(target)) return bad(409, 'That night is cancelled.')
  if (started(target, now) || started(from, now)) return bad(409, 'One of these nights has already started. Use Move instead.')
  const qty = b.quantity ?? 1
  if (!Number.isInteger(target.price) || (target.price as number) <= 0) return bad(409, 'That night has no price set.')
  const amount = input.amount ?? Math.round((target.price as number) * qty - Number(b.total_paid ?? 0) - Number(b.credit_used ?? 0))
  if (amount < MIN_CHARGE) return bad(409, 'There’s no difference to charge. Move them for free instead.')

  const deadline = new Date(String(input.deadline ?? ''))
  if (Number.isNaN(deadline.getTime())) return bad(400, 'Choose a deadline.')
  if (deadline.getTime() < now.getTime() + 15 * 60_000) return bad(400, 'The deadline must be at least 15 minutes from now.')
  const firstNight = [from, target].map((n) => new Date(`${n.event_date}T19:00:00+07:00`).getTime()).sort((x, y) => x - y)[0]
  if (deadline.getTime() > firstNight) return bad(400, 'The deadline must be before 7 PM on the earlier of the two nights.')

  if (target.capacity != null && !input.force) {
    const left = target.capacity - (await seatsTaken(db as any, target, b.id))
    if (qty > left) return bad(409, `Only ${Math.max(left, 0)} seat${left === 1 ? '' : 's'} left on ${target.night_name} (${target.event_date}).`, { overCapacity: true })
  }

  await closeOpenUpgrade(db, b.id) // a new request replaces the old one
  const { data: row, error } = await db.from('booking_upgrades').insert({
    booking_id: b.id, token: randomBytes(24).toString('base64url'), from_event_id: from.id, target_event_id: target.id,
    target_event_date: target.event_date, target_night_slug: target.night_slug, quantity: qty, amount_thb: amount, old_total_paid: Number(b.total_paid ?? 0),
    message: input.message?.trim() || null, deadline: deadline.toISOString(), hold_until: deadline.toISOString(), status: 'open', created_by: input.by,
  }).select('*').single()
  if (error || !row) { console.error('createUpgrade insert failed', error); return bad(500, 'Could not save the request. Try again.') }
  const u = row as any

  let email: 'sent' | 'no_email' | 'failed' = 'no_email'
  if (b.guest_email && !input.quiet) {
    const mail = { chooseUrl: input.chooseUrl ?? null,  guestName: b.guest_name, fromNight: from.night_name, fromDate: from.event_date, toNight: target.night_name, toDate: target.event_date, quantity: qty, price: (target.price as number) * qty, amount, deadline: u.deadline, link: upgradeLink(u.token), message: u.message }
    try {
      const { error: mailErr } = await sendEmail({ from: resendFromHeader('bcc'), to: b.guest_email, reply_to: brandFor('bcc').supportEmail, subject: upgradeEmailSubject(mail), html: generateUpgradeEmail(mail) })
      email = mailErr ? 'failed' : 'sent'
      if (mailErr) console.error('upgrade email failed', mailErr)
    } catch (e) { console.error('upgrade email failed', e); email = 'failed' }
  }
  await logActivity(db, b.guest_id, 'upgrade_sent', b.id, { to: target.event_date, amount, by: input.by }).catch(() => null)
  return { status: 200, ok: true, amount, email, link: upgradeLink(u.token), token: u.token }
}

// The guest picked a dearer night themselves (choice link or My account): hold
// the seats and go straight to payment. Nothing changes unless they pay.
export const GUEST_HOLD_MIN = 40
export async function startGuestPayment(db: SupabaseClient, input: { bookingId: string; targetEventId: string; amount: number }, now = new Date()): Promise<Result> {
  const r = await createUpgrade(db, { ...input, deadline: new Date(now.getTime() + GUEST_HOLD_MIN * 60_000).toISOString(), by: 'guest', quiet: true }, now)
  if (r.status === 400) return bad(409, 'It’s too close to the night to change this online. Please message us on WhatsApp.')
  return r.status === 200 ? payUpgrade(db, r.token, now) : r
}
/** The guest already has a payment waiting for this date: carry on with it. */
export async function resumePayment(db: SupabaseClient, bookingId: string, date: string, now = new Date()): Promise<Result | null> {
  const { data } = await db.from('booking_upgrades').select('token, target_event_date, deadline').eq('booking_id', bookingId).eq('status', 'open').maybeSingle()
  const u = data as any
  if (!u || u.target_event_date !== date || Date.parse(u.deadline) <= now.getTime()) return null
  const r = await payUpgrade(db, u.token, now)
  return r.status === 200 ? r : null
}
/** The owner said yes to a dearer night: email the guest the payment link.
 *  They have 24 h, or until 7 PM on the earlier night. */
export async function requestPayment(db: SupabaseClient, input: { bookingId: string; targetEventId: string; amount: number; by: string; chooseUrl?: string | null }, now = new Date()): Promise<Result> {
  const { data: b } = await db.from('bookings').select('event_date').eq('id', input.bookingId).maybeSingle()
  const { data: t } = await db.from('event_dates').select('event_date').eq('id', input.targetEventId).maybeSingle()
  if (!b || !t) return bad(404, 'Night not found.')
  const first = [(b as any).event_date, (t as any).event_date].sort()[0]
  const deadline = Math.min(now.getTime() + 24 * 3600_000, Date.parse(`${first}T19:00:00+07:00`))
  return createUpgrade(db, { ...input, deadline: new Date(deadline).toISOString() }, now)
}

type State = 'open' | 'expired' | 'paid' | 'moved' | 'refunded' | 'declined' | 'cancelled'
export function upgradeState(u: any, now = new Date()): State {
  if (u.status === 'paid') return u.moved_at ? (u.refunded_at ? 'refunded' : 'moved') : u.refunded_at ? 'refunded' : 'paid'
  if (u.status === 'open') return Date.parse(u.hold_until) > now.getTime() ? 'open' : 'expired'
  return u.status
}

/** The latest request on a booking, for the owner's Change page. */
export async function describeUpgrade(db: SupabaseClient, bookingId: string, now = new Date()) {
  const { data } = await db.from('booking_upgrades').select('*').eq('booking_id', bookingId).order('created_at', { ascending: false }).limit(1)
  const u = ((data ?? []) as any[])[0]
  if (!u) return null
  const { data: nights } = await db.from('event_dates').select('id, event_date, night_name').in('id', [u.from_event_id, u.target_event_id])
  const night = (id: string) => { const n = ((nights ?? []) as any[]).find((x) => x.id === id); return n ? { date: n.event_date, nightName: n.night_name } : null }
  return { state: upgradeState(u, now), amount: u.amount_thb, oldPaid: Number(u.old_total_paid), deadline: u.deadline, deadlineLabel: deadlineLabel(u.deadline), link: upgradeLink(u.token), from: night(u.from_event_id), to: night(u.target_event_id) }
}

async function byToken(db: SupabaseClient, token: string) {
  const { data } = await db.from('booking_upgrades').select('*').eq('token', token).maybeSingle()
  return data as any
}

/** What the guest's page shows. */
export async function guestView(db: SupabaseClient, token: string, now = new Date()): Promise<Result> {
  const u = await byToken(db, token)
  if (!u) return bad(404, 'This link is not valid.')
  const [{ data: bk }, from, target] = await Promise.all([
    db.from('bookings').select('guest_name, night_name, event_date, event_id, quantity, total_paid, status, ticket_token').eq('id', u.booking_id).maybeSingle(),
    loadNight(db, u.from_event_id), loadNight(db, u.target_event_id),
  ])
  const b = bk as any
  if (!b || !from || !target) return bad(404, 'This link is not valid.')
  const state = upgradeState(u, now)
  // Came from a choice link that is still open: "no" goes back to the options.
  const { data: opt } = await db.from('booking_options').select('token').eq('booking_id', u.booking_id).in('status', ['sent', 'chosen']).maybeSingle()
  const night = (n: any) => ({ nightName: n.night_name, date: n.event_date, startTime: n.startTime })
  return {
    chooseUrl: opt ? `/my-booking/${(opt as any).token}` : null,
    status: 200, state, amount: u.amount_thb, oldPaid: Number(u.old_total_paid), quantity: u.quantity, message: u.message,
    deadlineLabel: deadlineLabel(u.deadline), canPay: state === 'open' && now.getTime() < Date.parse(u.deadline),
    from: night(from), to: night(target), bookingActive: b.status === 'confirmed',
    current: { nightName: b.night_name, date: b.event_date, totalPaid: Number(b.total_paid ?? 0) },
    ticketUrl: b.status === 'confirmed' && b.ticket_token ? `/ticket/${b.ticket_token}` : null,
  }
}

export async function declineUpgrade(db: SupabaseClient, token: string): Promise<Result> {
  const u = await byToken(db, token)
  if (!u) return bad(404, 'This link is not valid.')
  if (u.status !== 'open') return bad(409, 'This request is already settled.')
  if (!(await closeOpenUpgrade(db, u.booking_id, 'declined'))) return bad(500, 'Could not save. Please try again.')
  const { data: b } = await db.from('bookings').select('guest_name').eq('id', u.booking_id).maybeSingle()
  if (u.created_by === 'guest') return { status: 200, ok: true } // they changed their own mind; nothing for the owner
  await tellOwner(`${(b as any)?.guest_name ?? 'Guest'} said no to the ${baht(u.amount_thb)} move`, ['They chose to keep their original night. Nothing changed, and the held seat is free again.'], u.booking_id)
  return { status: 200, ok: true }
}

/** Opens (or reopens) the Stripe payment page for the difference. */
export async function payUpgrade(db: SupabaseClient, token: string, now = new Date()): Promise<Result> {
  const u = await byToken(db, token)
  if (!u) return bad(404, 'This link is not valid.')
  if (u.status !== 'open') return bad(409, u.status === 'paid' ? 'This is already paid.' : 'This offer has ended.')
  if (now.getTime() >= Date.parse(u.deadline)) return bad(409, 'This offer has ended.')
  const [{ data: bk }, target] = await Promise.all([db.from('bookings').select('*').eq('id', u.booking_id).maybeSingle(), loadNight(db, u.target_event_id)])
  const b = bk as any
  if (!b || b.status !== 'confirmed' || b.event_id !== u.from_event_id || !target || isCancelledEvent(target) || started(target, now)) return bad(409, 'This offer has ended.')

  // One payment page at a time, so nobody pays twice.
  if (u.stripe_session_id && u.session_expires_at && Date.parse(u.session_expires_at) > now.getTime()) {
    const s: any = await stripe.checkout.sessions.retrieve(u.stripe_session_id).catch(() => null)
    if (s?.status === 'complete') return { status: 200, processing: true }
    if (s?.status === 'open' && s.url) return { status: 200, url: s.url }
  }
  const expires = new Date(now.getTime() + SESSION_MIN * 60_000)
  const link = upgradeLink(u.token)
  const label = `Upgrade to ${target.night_name}, ${formatEventDateLong(target.event_date)}`
  let session: any
  try {
    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ quantity: 1, price_data: { currency: 'thb', unit_amount: u.amount_thb * 100, product_data: { name: label } } }],
      ...(b.guest_email ? { customer_email: b.guest_email } : {}),
      expires_at: Math.floor(expires.getTime() / 1000),
      metadata: { flow: 'upgrade', upgrade_id: u.id },
      payment_intent_data: { description: `Bangkok Club Crawl: ${label}`, metadata: { flow: 'upgrade', upgrade_id: u.id, booking_id: b.id } },
      success_url: `${link}?paid=1`,
      cancel_url: link,
    })
  } catch (e) {
    console.error('payUpgrade: checkout failed', e)
    return bad(502, 'Payment is temporarily unavailable. Please try again in a few minutes.')
  }
  // Keep the seat while they pay, even if the deadline passes meanwhile.
  const hold = new Date(Math.max(Date.parse(u.deadline), expires.getTime())).toISOString()
  const { data: kept, error } = await db.from('booking_upgrades').update({ stripe_session_id: session.id, session_expires_at: expires.toISOString(), hold_until: hold }).eq('id', u.id).eq('status', 'open').select('id')
  if (error || !kept?.length) {
    await stripe.checkout.sessions.expire(session.id).catch(() => null)
    return bad(error ? 500 : 409, error ? 'Please try again.' : 'This offer has ended.')
  }
  return { status: 200, url: session.url }
}

/**
 * Stripe says the difference is paid. Safe to run again for the same payment:
 * every step sets a fixed result. Throws on a temporary problem so Stripe retries.
 */
export async function completeUpgrade(db: SupabaseClient, session: any): Promise<{ outcome: 'moved' | 'duplicate' | 'refunded' }> {
  const id = String(session.metadata?.upgrade_id ?? '')
  const payment = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null
  const { data, error } = await db.from('booking_upgrades').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  let u = data as any
  if (!payment) throw new Error(`upgrade ${id}: paid session without a payment`)

  const giveBack = async (why: string, bookingId: string | null, who: string) => {
    await stripe.refunds.create({ payment_intent: payment }, { idempotencyKey: `upgrade-return-${payment}` })
    if (u?.stripe_payment_id === payment) await db.from('booking_upgrades').update({ refunded_at: new Date().toISOString() }).eq('id', u.id)
    if (bookingId) await tellOwner(`Move payment refunded: ${who}`, [`${who} paid ${baht(session.amount_total / 100)}, but ${why}`, 'The payment was refunded automatically. The booking was not changed.'], bookingId)
    return { outcome: 'refunded' as const }
  }
  if (!u) { console.error(`upgrade webhook: ${id} not found, refunding ${payment}`); return giveBack('the request no longer exists.', null, 'Guest') }

  const { data: bk, error: bErr } = await db.from('bookings').select('*').eq('id', u.booking_id).maybeSingle()
  if (bErr) throw bErr
  const b = bk as any
  const who = b?.guest_name || 'Guest'

  if (u.status === 'open') {
    const { data: claimed, error: cErr } = await db.from('booking_upgrades').update({ status: 'paid', stripe_payment_id: payment, stripe_session_id: session.id, paid_at: new Date().toISOString() }).eq('id', u.id).eq('status', 'open').select('*')
    if (cErr) throw cErr
    if (claimed?.length) u = claimed[0]
    else { const again = await db.from('booking_upgrades').select('*').eq('id', u.id).maybeSingle(); u = again.data as any }
  }
  if (u.status !== 'paid') return giveBack('the request had already been cancelled.', u.booking_id, who)
  if (u.stripe_payment_id !== payment) return giveBack('they had already paid for this move.', u.booking_id, who)
  if (u.moved_at || u.refunded_at) return { outcome: 'duplicate' }

  const onTarget = b?.event_id === u.target_event_id
  if (!b || b.status !== 'confirmed' || (!onTarget && b.event_id !== u.from_event_id)) return giveBack('the booking was changed or cancelled in the meantime.', u.booking_id, who)
  if (Math.round(session.amount_total / 100) !== u.amount_thb || (session.currency && session.currency !== 'thb')) return giveBack('the amount didn’t match the request.', u.booking_id, who)

  // Fixed totals (not "+800"), so a retry can never add the money twice.
  const total = Number(u.old_total_paid) + u.amount_thb
  const line = `Paid ${baht(u.amount_thb)} to move to ${u.target_event_date} (${payment})`
  const { error: pErr } = await db.from('bookings').update({
    total_paid: total, price_per_person: Math.round((total + Number(b.credit_used ?? 0)) / (b.quantity ?? 1)),
    ...(String(b.notes ?? '').includes(payment) ? {} : { notes: b.notes ? `${b.notes} | ${line}` : line }),
  }).eq('id', b.id)
  if (pErr) throw pErr

  let email = 'sent'
  if (!onTarget) {
    // Their seat was held, so a full night doesn't stop them now.
    const ticket = b.ticket_token ? `\n\nYour ticket: ${getAppUrl('bcc')}/ticket/${b.ticket_token}` : ''
    const r = await rescheduleBooking(db as any, { bookingId: b.id, newEventId: u.target_event_id, force: true, message: `Thanks, we’ve received your ${baht(u.amount_thb)}. You’re moved, and here’s your new date.${ticket}` })
    if (r.status !== 200) throw new Error(`upgrade ${u.id}: move failed: ${r.body.error}`)
    email = r.body.email
  }
  const { error: mErr } = await db.from('booking_upgrades').update({ moved_at: new Date().toISOString() }).eq('id', u.id)
  if (mErr) throw mErr
  // They picked this night from a choice link: that's answered now.
  const { error: oErr } = await db.from('booking_options').update({ status: 'resolved', resolution: 'moved', preferred_event_id: u.target_event_id, preferred_date: u.target_event_date, resolved_at: new Date().toISOString(), resolved_note: `by guest, paid ${baht(u.amount_thb)}` })
    .eq('booking_id', b.id).in('status', ['sent', 'chosen'])
  if (oErr) console.error('completeUpgrade: choice link not closed', b.id, oErr)
  await logActivity(db, b.guest_id, 'upgraded', b.id, { to: u.target_event_date, amount: u.amount_thb }).catch(() => null)
  await checkVans(db, u.target_event_id, 'vans').catch(() => [])
  await tellOwner(`${who} paid ${baht(u.amount_thb)} and was moved`, [`Now on ${formatEventDateLong(u.target_event_date)}. Total paid: ${baht(total)}.`, email === 'sent' ? 'They got the confirmation email.' : 'The confirmation email didn’t send. Please message them.'], b.id)
  return { outcome: 'moved' }
}
