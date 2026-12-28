import { NextRequest, NextResponse } from 'next/server'
import { stripe } from '@/lib/stripe'
import { getServiceSupabase } from '@/lib/supabase'
import { generateTicketToken } from '@/lib/tickets'
import { formatBookingReference } from '@/lib/bookingReference'
import { resolveBookingByToken } from '@/lib/bookingResolution'
import { sendEmail } from '@/lib/sendEmail'
import { generateConfirmationEmail } from '@/emails/confirmation'
import type { Storefront } from '@/lib/storefront'
import { resendFromHeader } from '@/lib/storefrontBrand'
import { claimInvite } from '@/lib/hostInvites'
import { ensureGuest, logActivity } from '@/lib/guests'
import { consumeHold } from '@/lib/credit'
import { completeUpgrade } from '@/lib/upgrades'


export async function POST(req: NextRequest) {
  const body = await req.text()
  const sig = req.headers.get('stripe-signature')!

  let event

  try {
    event = stripe.webhooks.constructEvent(
      body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET!
    )
  } catch (err: any) {
    console.error('Webhook signature verification failed:', err.message)
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  // A booking is created only once Stripe reports the money as received:
  // checkout.session.completed with payment_status 'paid' (cards, and
  // PromptPay when it confirms instantly), or
  // checkout.session.async_payment_succeeded (PromptPay confirmed later).
  // Every other event, including async_payment_failed and expired, creates nothing.
  if (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.async_payment_succeeded') {
    return NextResponse.json({ received: true })
  }

  const session = event.data.object as any
  const meta = session.metadata

  // Single Meet Club checkouts are fulfilled only by /api/smc/webhook
  // (verified payment status, seat holds, attendee names, SMC email). Skip
  // them here so they can never create a second booking or a generic email.
  // BCC / New in Bangkok sessions never carry this label.
  if (meta?.flow === 'smc') {
    return NextResponse.json({ received: true, ignored: 'smc' })
  }

  if (session.payment_status !== 'paid') {
    // Checkout finished but payment is still processing (e.g. PromptPay).
    // async_payment_succeeded will arrive when it is paid.
    return NextResponse.json({ received: true, pending: session.payment_status })
  }

  // The difference for moving an existing booking: changes that booking and
  // never creates a new one. An error returns 500 so Stripe tries again.
  if (meta?.flow === 'upgrade') {
    try {
      return NextResponse.json({ received: true, ...(await completeUpgrade(getServiceSupabase(), session)) })
    } catch (err: any) {
      console.error('Webhook upgrade error:', err)
      return NextResponse.json({ error: 'upgrade_failed' }, { status: 500 })
    }
  }

  try {
    const supabase = getServiceSupabase()

    // ── Extract guest info from Stripe session ──
    const guestName = session.customer_details?.name || ''
    const guestEmail = session.customer_details?.email || ''
    const guestPhone = session.customer_details?.phone || ''
    const quantity = parseInt(meta.quantity || '1')
    const totalPaid = session.amount_total / 100 // Stripe stores in satang (smallest unit)
    // Note: Stripe uses smallest currency unit. For THB, 1 THB = 100 satang
    // so amount_total of 100000 = ฿1,000
    const promoCode = session.discounts?.[0]?.promotion_code
      ? (await stripe.promotionCodes.retrieve(session.discounts[0].promotion_code))?.code
      : null
    const discountAmount = session.total_details?.amount_discount
      ? session.total_details.amount_discount / 100
      : 0

    // Canonical identifiers — only present when the session came from the
    // dynamic (Product/Event-Instance) checkout path (Stage 6); the legacy
    // hardcoded-Price path never sets these. Coerce to null rather than
    // leaving undefined so the insert always sends an explicit value.
    const eventId = meta.event_id || null
    const productId = meta.product_id || null
    const productSlug = meta.product_slug || null
    // Only present on dynamic-path sessions created after Stage 10 Phase 5;
    // the legacy path and every pre-Phase-5 session never set these, so they
    // land as null on those bookings — no backfill attempted, matching the
    // additive/nullable convention every prior identifier column here
    // (event_id, product_id, ticket_token) already established.
    const storefront = meta.storefront || null
    const priceTier = meta.price_tier || null
    // For BRANDING (email header/footer/sender/appUrl) only — never for
    // access control. Coerces null/anything-not-'bnt' to 'bcc', matching
    // every other storefront default in this codebase.
    const brandStorefront: Storefront = storefront === 'bnt' ? 'bnt' : 'bcc'

    // Every paid booking gets a ticket token, regardless of which checkout
    // path produced it — the confirmation/ticket page and QR check-in
    // (Stage 9c/9d) key off this, not off event_id/product_id being present.
    const ticketToken = generateTicketToken()

    // ── Save booking to Supabase ──
    // .select('id') so we know the DB-generated id was actually persisted —
    // needed below to decide whether the email may reference this booking's
    // ticket at all (an insert failure must never point the customer at a
    // ticket_token that doesn't exist in `bookings`).
    // Finance matches on the charge id (ch_…/py_…). Best effort only — a
    // lookup failure must never block saving the booking.
    let stripeChargeId: string | null = null
    if (typeof session.payment_intent === 'string') {
      try {
        const pi = await stripe.paymentIntents.retrieve(session.payment_intent)
        stripeChargeId = typeof pi.latest_charge === 'string' ? pi.latest_charge : pi.latest_charge?.id ?? null
      } catch (e) {
        console.error('webhook: could not read latest_charge', e)
      }
    }

    // Phase 3C: a booking paid through a host's invite link is credited to
    // that host. The invite is claimed once; a retry of the same payment, a
    // second payment on the same link, or the host paying for themselves is
    // saved as a normal booking without credit. A lookup error never blocks
    // saving the paid booking.
    let hostInviteId: string | null = null
    if (meta.host_invite_code) {
      try {
        const claim = await claimInvite(supabase, String(meta.host_invite_code), eventId, guestEmail)
        hostInviteId = claim.inviteId
        if (!claim.inviteId) console.warn(`webhook: invite ${meta.host_invite_code} not credited (${claim.reason})`)
      } catch (e) {
        console.error('webhook: invite claim failed', e)
      }
    }

    const { data: insertedRows, error: dbError } = await supabase
      .from('bookings')
      .insert({
        night_slug: meta.night_slug,
        night_name: meta.night_name,
        event_date: meta.event_date,
        event_id: eventId,
        product_id: productId,
        storefront,
        price_tier: priceTier,
        guest_name: guestName,
        guest_email: guestEmail,
        guest_phone: guestPhone,
        guest_whatsapp: guestPhone, // same field — guest can update via WhatsApp
        quantity,
        price_per_person: Math.round((totalPaid + discountAmount) / quantity),
        total_paid: totalPaid,
        promo_code: promoCode,
        // Guest credit is applied as a Stripe discount; record it as credit, not a promo discount.
        discount_amount: Math.max(0, discountAmount - Number(meta.credit_amount || 0)),
        credit_used: Number(meta.credit_amount || 0),
        source: 'website',
        status: 'confirmed',
        stripe_session_id: session.id,
        stripe_payment_id: session.payment_intent,
        stripe_charge_id: stripeChargeId,
        ticket_token: ticketToken,
        ...(hostInviteId ? { host_invite_id: hostInviteId } : {}),
      })
      .select('id')

    // stripe_session_id is unique: a repeated delivery of the same payment
    // (Stripe retry, or both completed and async_payment_succeeded) finds the
    // booking already saved. Acknowledge without a second booking or email.
    if (dbError?.code === '23505' && /stripe_session_id/.test(`${dbError.message} ${dbError.details ?? ''}`)) {
      return NextResponse.json({ received: true, duplicate: true })
    }
    if (hostInviteId) {
      if (insertedRows?.[0]?.id) {
        await supabase.from('host_invites').update({ booking_id: insertedRows[0].id }).eq('id', hostInviteId)
      } else {
        // The booking didn't save: give the link back so the guest can retry.
        await supabase.from('host_invites').update({ used_at: null }).eq('id', hostInviteId).is('booking_id', null)
      }
    }

    if (dbError) {
      console.error('Supabase insert error:', dbError)
      // Don't fail the webhook — payment already processed
      // Log and continue to send email
    }

    const bookingId = insertedRows?.[0]?.id ?? null

    // Phase 3D: credit held for this checkout is now used on the booking.
    if (bookingId && meta.credit_hold) {
      try {
        const used = await consumeHold(supabase, String(meta.credit_hold), String(meta.credit_alloc || ''), bookingId)
        if (used !== Number(meta.credit_amount || 0)) {
          console.warn(`webhook: credit hold ${meta.credit_hold} used ฿${used} of ฿${meta.credit_amount}`)
          await supabase.from('bookings').update({ credit_used: used }).eq('id', bookingId)
        }
      } catch (e) {
        console.error('webhook: credit consume failed', e)
      }
    }

    // Guest record (one per email, across brands) and history. Best effort:
    // never blocks the confirmation email.
    if (bookingId) {
      try {
        const guestId = await ensureGuest(supabase, { email: guestEmail, name: guestName, phone: guestPhone })
        if (guestId) {
          await supabase.from('bookings').update({ guest_id: guestId }).eq('id', bookingId)
          await logActivity(supabase, guestId, 'booked', bookingId, { night: meta.night_name, date: meta.event_date, quantity })
        }
      } catch (e) {
        console.error('webhook: guest record failed', e)
      }
    }
    // Only reference the ticket in the email when the row actually landed —
    // an insert failure must never point the customer at a ticket_token
    // that doesn't exist in `bookings`.
    const ticket = bookingId ? { token: ticketToken, reference: formatBookingReference(productSlug, bookingId) } : null

    // Everything the product-driven email needs beyond the raw Stripe
    // metadata — real effective start time, meeting point, and optional
    // itinerary/inclusions/important-info — reuses the SAME resolver the
    // ticket page and check-in resolver already call, rather than a third
    // copy of the event_dates/products/product_content join.
    // resolveBookingByToken() itself degrades to nulls/empty-arrays (never
    // BCC-specific defaults) when event_id/product_id are absent.
    const resolved = ticket ? await resolveBookingByToken(supabase, ticketToken) : null

    // ── Send confirmation email via Resend ──
    const emailHtml = generateConfirmationEmail({
      guestName,
      nightName: resolved?.productName ?? meta.night_name,
      eventDate: meta.event_date,
      quantity,
      totalPaid,
      promoCode: promoCode || undefined,
      ticket,
      startTime: resolved?.startTime ?? null,
      meetingPointRaw: resolved?.meetingPointRaw ?? null,
      itinerary: resolved?.itinerary ?? [],
      whatsIncluded: resolved?.whatsIncluded ?? [],
      whatsNotIncluded: resolved?.whatsNotIncluded ?? [],
      importantInfo: resolved?.importantInfo ?? [],
      storefront: brandStorefront,
    })

    const { error: emailError } = await sendEmail({
      from: resendFromHeader(brandStorefront),
      to: guestEmail,
      subject: `You're booked — ${meta.night_name} on ${meta.formatted_date}`,
      html: emailHtml,
    })

    if (emailError) {
      console.error('Resend email error:', emailError)
    }

    // ── Notify Guide via email (internal alert) ── storefront tag in the
    // subject only — this inbox is internal ops, not customer-facing, so it
    // keeps its existing "BCC Bookings" sender identity regardless of which
    // storefront the booking came from.
    await sendEmail({
      from: `BCC Bookings <${process.env.RESEND_FROM}>`,
      to: process.env.ADMIN_NOTIFY_EMAIL!, // internal alert to founder's inbox
      subject: `[${brandStorefront.toUpperCase()}] New booking: ${meta.night_name} — ${meta.formatted_date} (${quantity} ticket${quantity > 1 ? 's' : ''})`,
      html: `
        <p><strong>New booking received</strong></p>
        <p>Night: ${meta.night_name}</p>
        <p>Date: ${meta.formatted_date}</p>
        <p>Guest: ${guestName}</p>
        <p>Email: ${guestEmail}</p>
        <p>Phone: ${guestPhone}</p>
        <p>Tickets: ${quantity}</p>
        <p>Total: ฿${totalPaid.toLocaleString()}</p>
        ${promoCode ? `<p>Promo code: ${promoCode}</p>` : ''}
        <p><a href="${process.env.NEXT_PUBLIC_APP_URL}/dashboard">View Dashboard →</a></p>
      `,
    })

    return NextResponse.json({ success: true })
  } catch (err: any) {
    console.error('Webhook processing error:', err)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
