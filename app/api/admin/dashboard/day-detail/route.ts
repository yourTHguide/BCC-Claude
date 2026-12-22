import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/admin-auth'
import { getServiceSupabase } from '@/lib/supabase'
import { attachContacts } from '@/lib/guestContact'
import { loadAnswers } from '@/lib/nightAnswers'

export const dynamic = 'force-dynamic'

// Security migration (Phase 2A): the Day Panel previously ran these three
// queries directly with the anon key (permissive public SELECT policies on
// bookings/ota_bookings/expenses — see PHASE4_CHECKPOINT.md's RLS audit).
// Same three filters/shapes, just behind requireAdmin() + the service role now.
export async function GET(req: NextRequest) {
  const auth = await requireRole(['owner', 'admin'])
  if ('response' in auth) return auth.response

  const { searchParams } = new URL(req.url)
  const eventDate = searchParams.get('eventDate')
  const nightSlug = searchParams.get('nightSlug')
  if (!eventDate || !nightSlug) {
    return NextResponse.json({ error: 'eventDate and nightSlug are required' }, { status: 400 })
  }

  const supabase = getServiceSupabase()
  const [b, o, e, wc] = await Promise.all([
    supabase.from('bookings').select('*, booking_attendees(full_name, position)').eq('event_date', eventDate).eq('night_slug', nightSlug).eq('status', 'confirmed'),
    supabase.from('ota_bookings').select('*').eq('event_date', eventDate).eq('night_slug', nightSlug),
    supabase.from('expenses').select('*').eq('event_date', eventDate).eq('night_slug', nightSlug),
    supabase.from('bookings').select('id, guest_name, guest_email, quantity, total_paid, source, booking_status, notes, created_at').eq('event_date', eventDate).eq('night_slug', nightSlug).eq('status', 'cancelled'),
  ])

  if (b.error || o.error || e.error) {
    console.error('admin/dashboard/day-detail: query error:', b.error || o.error || e.error)
    return NextResponse.json({ error: 'Failed to load day detail' }, { status: 500 })
  }

  // Refunded or refund-owed bookings (e.g. cancelled in Bókun) are listed
  // apart and left out of every count, seat and total.
  const web = (b.data ?? []) as any[]
  const allOta = (o.data ?? []) as any[]
  const web2 = web.filter((x) => !isGone(x.booking_status))
  const ota = allOta.filter((x) => !isGone(x.booking_status))
  const cancelled = [
    ...web.filter((x) => isGone(x.booking_status)).map((x) => cancelledRow('bookings', x)),
    ...((wc.data ?? []) as any[]).map((x) => cancelledRow('bookings', x)),
    ...allOta.filter((x) => isGone(x.booking_status)).map((x) => cancelledRow('ota_bookings', x)),
  ]

  // WhatsApp + email per booking, and what the guest left at online check-in.
  await attachContacts(supabase, web2, ota)

  // Guest answers to change links sent from this night (open, or settled in the last 48 h).
  const { data: ev } = await supabase.from('event_dates').select('id').eq('event_date', eventDate).eq('night_slug', nightSlug).maybeSingle()
  const answers = ev ? await loadAnswers(supabase, { eventIds: [(ev as any).id] }) : []

  return NextResponse.json({
    bookings: web2,
    otaBookings: ota,
    cancelled,
    answers,
    expenses: e.data ?? [],
  })
}

const isGone = (status: string | null | undefined) => status === 'refunded' || status === 'didnt_happen_refund_owed'

function cancelledRow(table: 'bookings' | 'ota_bookings', x: any) {
  const label = x.booking_status === 'didnt_happen_refund_owed' ? 'Cancelled · refund owed' : x.booking_status === 'refunded' ? 'Cancelled · refunded' : 'Cancelled'
  return {
    table, id: x.id, name: x.guest_name || x.guest_email || 'Guest', quantity: x.quantity ?? 1,
    source: table === 'bookings' ? 'website' : x.source, totalPaid: x.total_paid ?? 0, label,
    ref: x.booking_ref ?? null, notes: x.notes ?? null,
  }
}
