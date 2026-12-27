import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/admin-auth'
import { getServiceSupabase } from '@/lib/supabase'
import { bangkokToday } from '@/lib/dates'
import { canWorkNight } from '@/lib/hostReports'

export const dynamic = 'force-dynamic'

// Guests at each venue, counted by the host on arrival (the number we settle
// with the venue). Each host counts the whole group still together, not just
// their own van; hosts are not counted. Counts are never added (lib/venueCounts).
//   GET  → { open, counts: { venue1: { guests, at } … } } for this host
//   POST { venueKey, guests } → saved at once (from the night itself on)

const KEYS = ['venue1', 'venue2', 'venue3', 'venue4']

async function load(id: string, admin: any) {
  const db = getServiceSupabase()
  const { data: ev } = await db.from('event_dates').select('id, event_date, host_assigned, host_assigned_2, extra_hosts, venue_route').eq('id', id).maybeSingle()
  const e = ev as any
  if (!e) return { res: NextResponse.json({ error: 'Event not found' }, { status: 404 }) }
  if (!canWorkNight(admin, e.host_assigned, e.host_assigned_2, e.extra_hosts)) return { res: NextResponse.json({ error: 'Not your assigned event' }, { status: 403 }) }
  return { db, e, open: e.event_date <= bangkokToday() }
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdmin()
  if ('response' in auth) return auth.response
  const c = await load(params.id, auth.admin)
  if ('res' in c) return c.res
  const { data } = await c.db.from('venue_counts').select('venue_key, venue, guests, updated_at').eq('event_id', c.e.id).eq('host_user_id', auth.admin.userId)
  const counts: Record<string, { guests: number; at: string }> = {}
  const byVenue: Record<string, number> = {}
  for (const r of (data ?? []) as any[]) { counts[r.venue_key] = { guests: r.guests, at: r.updated_at }; byVenue[r.venue] = r.guests }
  return NextResponse.json({ open: c.open, counts, byVenue })
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdmin()
  if ('response' in auth) return auth.response
  const c = await load(params.id, auth.admin)
  if ('res' in c) return c.res
  if (!c.open) return NextResponse.json({ error: 'Venue counts open on the night itself.' }, { status: 409 })
  const body = await req.json().catch(() => ({}))
  const key = String(body.venueKey ?? '')
  const guests = Number(body.guests)
  const venue = KEYS.includes(key) ? String(c.e.venue_route?.[key] ?? '').trim() : ''
  if (!venue) return NextResponse.json({ error: 'Unknown venue.' }, { status: 400 })
  if (!Number.isInteger(guests) || guests < 0 || guests > 200) return NextResponse.json({ error: 'Enter the number of guests.' }, { status: 400 })
  const at = new Date().toISOString()
  const { error } = await c.db.from('venue_counts').upsert({
    event_id: c.e.id, host_user_id: auth.admin.userId, host_name: auth.admin.displayName ?? auth.admin.email ?? 'Host',
    venue_key: key, venue, guests, updated_at: at,
  }, { onConflict: 'event_id,host_user_id,venue_key' })
  if (error) return NextResponse.json({ error: 'Could not save — try again.' }, { status: 500 })
  return NextResponse.json({ ok: true, at })
}

