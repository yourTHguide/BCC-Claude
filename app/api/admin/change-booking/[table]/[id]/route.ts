import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/admin-auth'
import { getServiceSupabase } from '@/lib/supabase'
import { BOOKING_ACTION_ROLES } from '@/lib/bookingActions'
import { offerChoice, cancelOption } from '@/lib/bookingOptions'
import { createUpgrade } from '@/lib/upgrades'
import { closeOpenUpgrade } from '@/lib/upgradeSeats'
import { credit, loadChange, moveNow, propose, refund, refundDone, type BookingTable } from '@/lib/changeBooking'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

// Change booking panel (ops Phase 4), for a website (`bookings`) or OTA
// (`ota_bookings`) booking. GET → what the panel shows. POST { action }:
//   refund       { override?, message? }   1. cancel with refund (locked from 7 PM on the night)
//   refund_done  {}                         OTA: the platform refund was done
//   move         { targetEventId | targetDate, message?, force? }  2. move now
//   propose      { targetEventId | targetDate, message? }          3. propose to the guest
//   credit       {}                         4. save as credit (website only)
//   offer        { allowed[], proposedEventId?, message? }  let the guest choose (website)
//   withdraw     {}                         cancel the open link
//   charge       { targetEventId, deadline, message?, force? }  move once the guest pays the difference (website)
//   withdraw_charge {}                      cancel that request
const TABLES: BookingTable[] = ['bookings', 'ota_bookings']

export async function GET(_req: NextRequest, { params }: { params: { table: string; id: string } }) {
  const auth = await requireRole(BOOKING_ACTION_ROLES)
  if ('response' in auth) return auth.response
  if (!TABLES.includes(params.table as BookingTable)) return NextResponse.json({ error: 'Unknown booking type.' }, { status: 400 })
  try {
    const d = await loadChange(getServiceSupabase(), params.table as BookingTable, params.id)
    if (!d) return NextResponse.json({ error: 'Booking not found.' }, { status: 404 })
    return NextResponse.json(d)
  } catch (err) {
    console.error('change booking GET error', err)
    return NextResponse.json({ error: 'Could not load the booking.' }, { status: 500 })
  }
}

export async function POST(req: NextRequest, { params }: { params: { table: string; id: string } }) {
  const auth = await requireRole(BOOKING_ACTION_ROLES)
  if ('response' in auth) return auth.response
  const table = params.table as BookingTable
  if (!TABLES.includes(table)) return NextResponse.json({ error: 'Unknown booking type.' }, { status: 400 })
  const db = getServiceSupabase()
  const body = await req.json().catch(() => ({}))
  const by = auth.admin.displayName ?? auth.admin.email ?? 'owner'
  const target = { targetEventId: body.targetEventId ? String(body.targetEventId) : null, targetDate: /^\d{4}-\d{2}-\d{2}$/.test(String(body.targetDate ?? '')) ? String(body.targetDate) : null }
  const message = typeof body.message === 'string' ? body.message.slice(0, 1000) : null
  let r
  try {
    switch (body.action) {
      case 'refund': r = await refund(db, table, params.id, { override: body.override === true, message, by }); break
      case 'refund_done':
        if (table !== 'ota_bookings') return NextResponse.json({ error: 'Only for OTA bookings.' }, { status: 400 })
        r = await refundDone(db, params.id, by); break
      case 'move': r = await moveNow(db, table, params.id, { ...target, message, force: body.force === true, by }); break
      case 'propose': r = await propose(db, table, params.id, { ...target, message, by }); break
      case 'credit': r = await credit(db, table, params.id, by); break
      case 'offer':
        if (table !== 'bookings') return NextResponse.json({ error: 'For OTA bookings, send the message in the platform inbox.' }, { status: 400 })
        r = await offerChoice(db, { bookingId: params.id, allowed: Array.isArray(body.allowed) ? body.allowed.map(String) : [], proposedEventId: target.targetEventId, message, by }); break
      case 'charge':
        if (table !== 'bookings') return NextResponse.json({ error: 'For OTA bookings, charge the difference on the platform.' }, { status: 400 })
        r = await createUpgrade(db, { bookingId: params.id, targetEventId: target.targetEventId, deadline: body.deadline, message, force: body.force === true, by }); break
      case 'withdraw_charge':
        r = (await closeOpenUpgrade(db, params.id)) ? { status: 200, ok: true } : { status: 409, error: 'That request is already settled. Reload the page.' }; break
      case 'withdraw': r = await cancelOption(db, params.id); break
      default: return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
    }
  } catch (err) {
    console.error('change booking POST error', err)
    return NextResponse.json({ error: 'Something went wrong — check the booking before trying again.' }, { status: 500 })
  }
  const { status, ...rest } = r
  // Settled here: an open choice link for this booking no longer applies.
  if (status === 200 && table === 'bookings' && ['refund', 'move', 'credit', 'charge'].includes(body.action)) await cancelOption(db, params.id).catch(() => null)
  // And a choice link replaces an open pay-the-difference request.
  if (status === 200 && table === 'bookings' && ['offer', 'propose', 'withdraw'].includes(body.action)) await closeOpenUpgrade(db, params.id)
  return NextResponse.json(rest, { status })
}
