import { NextRequest, NextResponse } from 'next/server'
import { arrivalUpdate, peopleHere } from '@/lib/arrivals'
import { requireAdmin } from '@/lib/admin-auth'
import { getServiceSupabase } from '@/lib/supabase'
import { resolveBookingByToken, type ResolvedBooking } from '@/lib/bookingResolution'
import { formatBookingReference } from '@/lib/bookingReference'

export const dynamic = 'force-dynamic'

// QR check-in resolver (Stage 9d) — the reusable foundation any future SNX
// Event Operations UI calls, not something New in Bangkok or BCC own
// specially. GET resolves+previews (no mutation, safe to call from the
// ticket-lookup landing page before committing to a check-in). POST
// confirms. Both require an admin session — covered automatically by
// middleware.ts's existing `/api/admin/:path*` matcher, no middleware change
// needed. The token IS the credential; there is no separate booking-id
// lookup path here.
//
// MVP semantics, deliberately not exceeded here: `bookings.attendance_status`
// is one value per booking row, not per guest. A booking with quantity > 1
// checks in as a whole — there is no partial "2 of 3 guests" check-in.
// Building that would need a materially larger data-model change (a
// per-guest/per-seat table), which Stage 9 explicitly does not build. The
// `quantity` on the response is informational context for the host, not a
// counter this endpoint can partially decrement.

// Hosts ('staff') never receive the amount paid — same rule as the host
// event routes. The check-in page itself no longer shows the amount to
// anyone (a guest's QR opens it straight from the phone camera, so the page
// can't tell who is scanning); owner/admin still get the field.
function toResponseShape(booking: ResolvedBooking, reference: string, alreadyCheckedIn: boolean, showPaid: boolean) {
  return {
    booking: {
      id: booking.id,
      guestName: booking.guestName,
      guestEmail: booking.guestEmail,
      quantity: booking.quantity,
      ...(showPaid ? { totalPaid: booking.totalPaid } : {}),
      status: booking.status,
      attendanceStatus: booking.attendanceStatus,
      arrivedCount: peopleHere({ status: booking.attendanceStatus, arrived: booking.arrivedCount, quantity: booking.quantity }),
      reference,
      attendeeNames: booking.attendeeNames,
    },
    event: {
      eventDate: booking.eventDate,
      startTime: booking.startTime,
      nightName: booking.nightName,
    },
    product: {
      name: booking.productName,
      slug: booking.productSlug,
    },
    alreadyCheckedIn,
  }
}

export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  const auth = await requireAdmin()
  if ('response' in auth) return auth.response

  const supabase = getServiceSupabase()
  const booking = await resolveBookingByToken(supabase, params.token)
  if (!booking) return NextResponse.json({ error: 'Ticket not found' }, { status: 404 })

  const reference = formatBookingReference(booking.productSlug, booking.id)
  const shape = toResponseShape(booking, reference, booking.attendanceStatus === 'checked_in', auth.admin.role !== 'staff')
  return NextResponse.json(shape)
}

// POST { arrived? } — how many of the booking are here (default: all).
// Group bookings can be checked in part-way and topped up later.
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const auth = await requireAdmin()
  if ('response' in auth) return auth.response

  const supabase = getServiceSupabase()
  const booking = await resolveBookingByToken(supabase, params.token)
  if (!booking) {
    return NextResponse.json({ error: 'Ticket not found' }, { status: 404 })
  }

  const reference = formatBookingReference(booking.productSlug, booking.id)

  if (booking.status === 'cancelled' || booking.status === 'refunded') {
    return NextResponse.json({ error: 'This booking was cancelled or refunded' }, { status: 409 })
  }

  const body = await req.json().catch(() => ({}))
  const here = peopleHere({ status: booking.attendanceStatus, arrived: booking.arrivedCount, quantity: booking.quantity })
  const want = body?.arrived == null ? booking.quantity : Number(body.arrived)
  if (!Number.isFinite(want) || want < 1) return NextResponse.json({ error: 'Choose how many are here.' }, { status: 400 })
  // Repeat scan (or no change): report the existing state so the UI shows
  // "Already checked in" instead of a fresh success.
  if (booking.attendanceStatus === 'checked_in' && Math.min(want, booking.quantity) === here) {
    return NextResponse.json(toResponseShape(booking, reference, true, auth.admin.role !== 'staff'))
  }

  const upd = arrivalUpdate(want, booking.quantity)
  const { error } = await supabase
    .from('bookings')
    .update(upd)
    .eq('id', booking.id)

  if (error) {
    console.error('admin/checkin: update error:', error)
    return NextResponse.json({ error: 'Failed to check in' }, { status: 500 })
  }

  return NextResponse.json(
    toResponseShape({ ...booking, attendanceStatus: upd.attendance_status, arrivedCount: upd.arrived_count }, reference, false, auth.admin.role !== 'staff')
  )
}
