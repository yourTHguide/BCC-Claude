import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/admin-auth'
import { getServiceSupabase } from '@/lib/supabase'
import { CHANNELS, loadTonight, type Channel } from '@/lib/tonight'
import { routeStops } from '@/lib/hostReports'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

// Tonight page data (ops Phase 3): 7 PM decision + 8 PM checklist for one night.
// GET → loadTonight. POST { action }:
//   venue_sent   { venueKey, channel? } → tick a venue as told (channel defaults to its saved one)
//   venue_unsent { venueKey }           → untick
//   venue_channel { venue, channel: 'whatsapp' | 'line' } → how this venue is told from now on
export async function GET(_req: NextRequest, { params }: { params: { eventId: string } }) {
  const auth = await requireRole(['owner', 'admin'])
  if ('response' in auth) return auth.response
  try {
    const t = await loadTonight(getServiceSupabase(), params.eventId)
    if (!t) return NextResponse.json({ error: 'Night not found.' }, { status: 404 })
    return NextResponse.json(t)
  } catch (err) {
    console.error('tonight GET error', err)
    return NextResponse.json({ error: 'Could not load tonight.' }, { status: 500 })
  }
}

export async function POST(req: NextRequest, { params }: { params: { eventId: string } }) {
  const auth = await requireRole(['owner', 'admin'])
  if ('response' in auth) return auth.response
  const db = getServiceSupabase()
  const body = await req.json().catch(() => ({}))
  const { data: ev } = await db.from('event_dates').select('id, event_date, night_name, venue_route').eq('id', params.eventId).maybeSingle()
  if (!ev) return NextResponse.json({ error: 'Night not found.' }, { status: 404 })
  const stops = routeStops((ev as any).venue_route)
  const who = auth.admin.displayName ?? auth.admin.email ?? 'owner'

  if (body.action === 'venue_channel') {
    const venue = String(body.venue ?? '').trim()
    if (!venue || !CHANNELS.includes(body.channel)) return NextResponse.json({ error: 'Pick WhatsApp or LINE.' }, { status: 400 })
    const { error } = await db.from('venue_channels').upsert({ venue, channel: body.channel, updated_at: new Date().toISOString() }, { onConflict: 'venue' })
    if (error) return NextResponse.json({ error: 'Could not save.' }, { status: 500 })
    return NextResponse.json({ ok: true })
  }

  const stop = stops.find((s) => s.key === body.venueKey)
  if (!stop) return NextResponse.json({ error: 'That venue is not on tonight’s route.' }, { status: 400 })

  if (body.action === 'venue_sent') {
    let channel: Channel | 'other' = CHANNELS.includes(body.channel) ? body.channel : 'other'
    if (channel === 'other') {
      const { data: c } = await db.from('venue_channels').select('channel').eq('venue', stop.venue).maybeSingle()
      channel = ((c as any)?.channel as Channel) ?? 'whatsapp'
    }
    const sentAt = new Date().toISOString()
    const { error } = await db.from('venue_notices').upsert({ event_id: params.eventId, venue_key: stop.key, venue: stop.venue, channel, sent_at: sentAt, sent_by: who }, { onConflict: 'event_id,venue_key' })
    if (error) return NextResponse.json({ error: 'Could not save.' }, { status: 500 })
    return NextResponse.json({ ok: true, sentAt })
  }
  if (body.action === 'venue_unsent') {
    const { error } = await db.from('venue_notices').delete().eq('event_id', params.eventId).eq('venue_key', stop.key)
    if (error) return NextResponse.json({ error: 'Could not save.' }, { status: 500 })
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
