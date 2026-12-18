import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/admin-auth'
import { getServiceSupabase } from '@/lib/supabase'
import { bangkokToday, hostWindowStart } from '@/lib/dates'

export const dynamic = 'force-dynamic'

// Stage 9j — host RBAC foundation. Lists upcoming Event Instances a Host
// may operate. `requireAdmin()` (not requireRole) — any admin_users member,
// owner/admin/staff, may call this; the FILTER is what changes by role, not
// the auth gate itself.
//
// A 'staff' role is matched to event_dates.host_assigned by display_name —
// see the caveat on AdminUser.displayName in lib/admin-auth.ts. Owner/admin
// get the SAME actionable-only filtering as staff (see below) — this view
// IS "Host Operations", regardless of who's looking at it; an owner's full,
// unfiltered access to every event_dates row (open/closed, with or without
// bookings) stays on the existing /dashboard calendar, unchanged. Owner/
// admin skip only the host_assigned match, so they see every ACTIONABLE
// event rather than none — which doubles as this feature's own QA path: an
// owner can open /dashboard/host and click into any of them to see exactly
// the redacted view a real host would see, through the SAME code path.
//
// Stage 9k (round 2) — "actionable only": a closed date with zero bookings
// and no operational work in progress is noise for a host and is now
// excluded from this list entirely (not deleted, not hidden client-side —
// simply never returned). An event_dates row qualifies if ANY of:
//   • is_open = true (bookable, so still relevant to operate)
//   • event_date = today (Bangkok) — today's/live event, regardless of state
//   • operation_verdict has moved past the default 'Pending' (active
//     operational work — pre-confirmation, confirmed, cancelled/
//     rescheduled, completed, reviewed)
//   • has ≥1 real booking (website `bookings` or manually-entered
//     `ota_bookings`) for that (event_date, night_slug)
export async function GET(req: NextRequest) {
  const auth = await requireAdmin()
  if ('response' in auth) return auth.response

  const supabase = getServiceSupabase()
  // Nights stay listed for 24 hours after their date ('Last night'), so the
  // host can still open them, check guests in and add expenses.
  const today = bangkokToday()
  const from = hostWindowStart()
  let query = supabase
    .from('event_dates')
    .select('id, event_date, night_name, night_slug, is_open, host_assigned, host_assigned_2, operation_verdict')
    .gte('event_date', from)
    .order('event_date', { ascending: true })

  // ?mine=1 lets an owner/admin see exactly what a host sees: only the
  // nights they're assigned to themselves (e.g. Guide hosting tonight).
  const mine = new URL(req.url).searchParams.get('mine') === '1'
  // A host may be the night's host or the host of Van 2, 3, 4 or 5.
  let data: any[] | null = null
  let error: any = null
  if (auth.admin.role === 'staff' || mine) {
    const name = auth.admin.displayName ?? '__none__'
    const base = () => supabase.from('event_dates')
      .select('id, event_date, night_name, night_slug, is_open, host_assigned, host_assigned_2, extra_hosts, operation_verdict')
      .gte('event_date', from).order('event_date', { ascending: true })
    const [a, b, c] = await Promise.all([base().eq('host_assigned', name), base().eq('host_assigned_2', name), base().contains('extra_hosts', [name])])
    error = a.error || b.error || c.error
    const seen = new Set<string>()
    data = [...(a.data ?? []), ...(b.data ?? []), ...(c.data ?? [])].filter((e: any) => !seen.has(e.id) && !!seen.add(e.id)).sort((x: any, y: any) => x.event_date.localeCompare(y.event_date))
  } else {
    const r = await query
    data = r.data
    error = r.error
  }
  if (error) {
    console.error('admin/host/events: query error:', error)
    return NextResponse.json({ error: 'Failed to load events' }, { status: 500 })
  }

  const candidates = data ?? []
  const viewer = { role: auth.admin.role, displayName: auth.admin.displayName, today }
  if (candidates.length === 0) {
    return NextResponse.json({ events: [], viewer })
  }

  // Booking counts per (event_date, night_slug) — a single pair of queries
  // across the whole candidate date range, not one query per event.
  const dates = Array.from(new Set(candidates.map((e: any) => e.event_date)))
  const [{ data: bookingRows }, { data: otaRows }] = await Promise.all([
    supabase.from('bookings').select('event_date, night_slug').eq('status', 'confirmed').in('event_date', dates),
    supabase.from('ota_bookings').select('event_date, night_slug').in('event_date', dates),
  ])
  const bookedKeys = new Set(
    [...(bookingRows ?? []), ...(otaRows ?? [])].map((b: any) => `${b.event_date}::${b.night_slug}`)
  )

  const actionable = candidates.filter((e: any) => {
    if (e.is_open) return true
    if (e.event_date <= today) return true // tonight or last night (24-hour window)
    if (e.operation_verdict && e.operation_verdict !== 'Pending') return true
    if (bookedKeys.has(`${e.event_date}::${e.night_slug}`)) return true
    return false
  })

  return NextResponse.json({
    events: actionable.map((e: any) => ({
      id: e.id,
      eventDate: e.event_date,
      nightName: e.night_name,
      nightSlug: e.night_slug,
      isOpen: e.is_open,
      hostAssigned: e.host_assigned,
      operationVerdict: e.operation_verdict,
    })),
    viewer,
  })
}
