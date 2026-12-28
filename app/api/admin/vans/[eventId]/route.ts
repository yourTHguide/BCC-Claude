import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/admin-auth'
import { getServiceSupabase } from '@/lib/supabase'
import { loadVanNight } from '@/lib/vanData'
import { MAX_VANS, biggerVansPlan, capacityFor, totalSeats } from '@/lib/vans'
import { vanHost } from '@/lib/nightHosts'
import { BCC_PRODUCT_SLUG } from '@/lib/bookingAvailability'
import { optionLink, proposeDateToNight, resolveOption, sendOptions } from '@/lib/bookingOptions'

export const dynamic = 'force-dynamic'

// Owner van controls for one night (Phase 3D).
// GET: van split and status. POST { action }:
//   set_vans { count: 1–5 }    → van setting (all regular vans); capacity follows (10 per van)
//   add_van / remove_van       → one more van (+10 seats, on sale) / drop the newest van (only when empty)
//   set_host { van, name }     → the host of van 2–5 (null to clear); set_host2 { name } = van 2
//   van2     { state: 'running' | 'closed' | 'open' } → run, close (stop sales) or reopen the newest van
//   bigger_van(s) → the newest van is short: drop it and make just enough of the
//                   other vans bigger (12 seats) to take everyone; sales stop there
//   send_options { reason: 'night_short' | 'van2_short' } → email website guests (whole night / newest van) their choice link
//   propose_all { scope: 'night' | 'van2', targetEventId, message? } → one new night proposed to everyone (or the newest van)
//   resolve  { optionId, resolution: 'refunded' | 'moved' | 'credited', targetEventId? } → approve
export async function GET(_req: NextRequest, { params }: { params: { eventId: string } }) {
  const auth = await requireRole(['owner', 'admin'])
  if ('response' in auth) return auth.response
  try {
    const d = await loadVanNight(getServiceSupabase(), params.eventId)
    if (!d) return NextResponse.json({ error: 'Night not found.' }, { status: 404 })
    const db = getServiceSupabase()
    const { data: opts } = await db.from('booking_options').select('id, booking_id, token, reason, sent_at, reminder_sent_at, choice, proposed_event_id, preferred_event_id, preferred_date, preference_note, chosen_at, status, resolution, resolved_at').eq('event_id', d.event.id).order('sent_at', { ascending: true })
    const options = (opts ?? []) as any[]
    const bIds = options.map((o) => o.booking_id)
    const evIds = options.flatMap((o) => [o.preferred_event_id, o.proposed_event_id]).filter(Boolean)
    const [{ data: bks }, { data: evs }] = await Promise.all([
      bIds.length ? db.from('bookings').select('id, guest_name, guest_phone, guest_whatsapp, quantity, total_paid').in('id', bIds) : Promise.resolve({ data: [] }),
      evIds.length ? db.from('event_dates').select('id, event_date, night_name').in('id', evIds) : Promise.resolve({ data: [] }),
    ])
    const bk = new Map(((bks ?? []) as any[]).map((b) => [b.id, b]))
    const optIds = options.map((o) => o.id)
    const { data: crs } = optIds.length ? await db.from('guest_credits').select('id, option_id, amount, used_amount, status').in('option_id', optIds) : { data: [] }
    const creditByOpt = new Map(((crs ?? []) as any[]).map((c) => [c.option_id, c]))
    const ev = new Map(((evs ?? []) as any[]).map((e) => [e.id, e]))
    return NextResponse.json({
      vanCount: d.vanCount, bigVans: d.bigVans, maxVans: MAX_VANS, advice: d.advice, host: d.event.host_assigned, host2: d.event.host_assigned_2,
      hosts: Array.from({ length: d.vanCount }, (_, i) => vanHost(d.event, i + 1)), van2State: d.event.van2_state, capacity: d.event.capacity, taken: d.taken, split: d.split, status: d.status,
      // The guest's personal link (owner only), to send on WhatsApp or copy.
      options: options.map(({ token, ...o }) => ({ ...o, credit: creditByOpt.get(o.id) ?? null, link: optionLink(token), phone: bk.get(o.booking_id)?.guest_whatsapp || bk.get(o.booking_id)?.guest_phone || null, guestName: bk.get(o.booking_id)?.guest_name ?? 'Guest', quantity: bk.get(o.booking_id)?.quantity ?? 1, totalPaid: bk.get(o.booking_id)?.total_paid ?? 0, preferred: o.preferred_event_id ? ev.get(o.preferred_event_id) ?? null : null, proposed: o.proposed_event_id ? ev.get(o.proposed_event_id) ?? null : null })),
    })
  } catch (err) {
    console.error('vans GET error', err)
    return NextResponse.json({ error: 'Could not load the vans.' }, { status: 500 })
  }
}

export async function POST(req: NextRequest, { params }: { params: { eventId: string } }) {
  const auth = await requireRole(['owner', 'admin'])
  if ('response' in auth) return auth.response
  const db = getServiceSupabase()
  const body = await req.json().catch(() => ({}))
  const d = await loadVanNight(db, params.eventId).catch(() => null)
  if (!d) return NextResponse.json({ error: 'Night not found.' }, { status: 404 })
  const { data: prod } = await db.from('products').select('slug').eq('id', d.event.product_id).maybeSingle()
  if ((prod as any)?.slug !== BCC_PRODUCT_SLUG) return NextResponse.json({ error: 'Vans are only for Club Crawl nights.' }, { status: 409 })
  let patch: Record<string, unknown>
  const n = d.vanCount
  const big = d.bigVans
  const extra = (Array.isArray(d.event.extra_hosts) ? d.event.extra_hosts : []) as (string | null)[]
  // A new van setting; hosts of vans that no longer exist are cleared (Van 3–5).
  const vansPatch = (count: number, bigVans: number, state: string, capacity?: number) => ({
    van_count: count, big_vans: bigVans, van2_state: state, capacity: capacity ?? capacityFor(count, bigVans, state, d.taken),
    ...(extra.length > Math.max(0, count - 2) ? { extra_hosts: extra.slice(0, Math.max(0, count - 2)) } : {}),
  })
  if (body.action === 'set_vans') {
    const count = Number(body.count)
    if (!Number.isInteger(count) || count < 1 || count > MAX_VANS) return NextResponse.json({ error: `Choose 1 to ${MAX_VANS} vans.` }, { status: 400 })
    const state = count >= 2 && count === n ? d.event.van2_state : 'open'
    patch = vansPatch(count, 0, state)
  } else if (body.action === 'add_van') {
    if (n >= MAX_VANS) return NextResponse.json({ error: `${MAX_VANS} vans is the most a night can run.` }, { status: 409 })
    patch = vansPatch(n + 1, big, 'open')   // the van before it is now running
  } else if (body.action === 'remove_van') {
    if (n < 2) return NextResponse.json({ error: 'There is only one van.' }, { status: 409 })
    const nv = d.status.newest!
    if (nv.guests > 0 || d.status.over > 0) return NextResponse.json({ error: `Van ${n} has ${nv.guests + d.status.over} guest(s). Use bigger vans, or send them their options first.` }, { status: 409 })
    const count = n - 1
    patch = vansPatch(count, Math.min(big, count), 'open')   // the van before it is the newest again, still to decide
  } else if (body.action === 'bigger_van' || body.action === 'bigger_vans') {
    if (n === 1 && big >= 1) return NextResponse.json({ error: 'This night already runs one bigger van.' }, { status: 409 })
    const plan = biggerVansPlan(n, d.taken)
    if (!plan) return NextResponse.json({ error: `${d.taken} guests won’t fit ${n === 1 ? 'one bigger van (12 seats)' : `${n - 1} van(s), even all bigger (12 seats)`}.` }, { status: 409 })
    const bigVans = Math.max(plan.bigVans, n === 1 ? 1 : 0)
    // One van left: closed, so Bókun never reopens Van 2 by itself. More: they all run.
    patch = vansPatch(plan.vanCount, bigVans, plan.vanCount >= 2 ? 'running' : 'closed', totalSeats(plan.vanCount, bigVans))
  } else if (body.action === 'set_host2' || body.action === 'set_host') {
    const van = body.action === 'set_host2' ? 2 : Number(body.van)
    if (!Number.isInteger(van) || van < 2 || van > n) return NextResponse.json({ error: 'Choose one of this night’s vans (Van 2 or later).' }, { status: 400 })
    const name = body.name ? String(body.name).trim().slice(0, 60) : null
    if (name && name === d.event.host_assigned) return NextResponse.json({ error: 'That’s already the main host.' }, { status: 400 })
    const other = Array.from({ length: n }, (_, i) => i + 1).find((v) => v !== van && v !== 1 && name && vanHost(d.event, v) === name)
    if (other) return NextResponse.json({ error: `${name} already hosts Van ${other}.` }, { status: 400 })
    if (van === 2) patch = { host_assigned_2: name }
    else {
      const next = Array.from({ length: Math.max(extra.length, van - 2) }, (_, i) => extra[i] ?? null)
      next[van - 3] = name
      while (next.length && !next[next.length - 1]) next.pop()
      patch = { extra_hosts: next }
    }
  } else if (body.action === 'van2') {
    if (n < 2) return NextResponse.json({ error: 'This night runs one van.' }, { status: 409 })
    const state = String(body.state)
    if (!['running', 'closed', 'open'].includes(state)) return NextResponse.json({ error: 'Unknown van state.' }, { status: 400 })
    patch = { van2_state: state, capacity: capacityFor(n, big, state, d.taken) }
  } else if (body.action === 'send_options') {
    const reason = body.reason === 'van2_short' ? 'van2_short' : body.reason === 'night_short' ? 'night_short' : null
    if (!reason) return NextResponse.json({ error: 'Choose whole night or van 2.' }, { status: 400 })
    if (reason === 'van2_short' && n < 2) return NextResponse.json({ error: 'This night runs one van.' }, { status: 409 })
    try {
      const r = await sendOptions(db, d.event.id, reason)
      // The newest van not running: stop its sales too.
      if (reason === 'van2_short' && d.event.van2_state !== 'closed') await db.from('event_dates').update({ van2_state: 'closed', capacity: capacityFor(n, big, 'closed', d.taken) }).eq('id', d.event.id)
      console.log(`[vans] ${auth.admin.email ?? auth.admin.userId} sent ${reason} options for ${d.event.event_date} to ${r.sent.length}`)
      return NextResponse.json({ ok: true, ...r })
    } catch (err) {
      console.error('send options error', err)
      return NextResponse.json({ error: 'Could not send the options. Try again — guests already emailed are skipped.' }, { status: 500 })
    }
  } else if (body.action === 'propose_all') {
    const scope = body.scope === 'van2' ? 'van2' : 'night'
    if (scope === 'van2' && n < 2) return NextResponse.json({ error: 'This night runs one van.' }, { status: 409 })
    const r = await proposeDateToNight(db, d.event.id, scope, String(body.targetEventId ?? ''), body.message ? String(body.message) : null)
    if (r.status !== 200) return NextResponse.json({ error: r.error, ...r }, { status: r.status })
    if (scope === 'van2' && d.event.van2_state !== 'closed') await db.from('event_dates').update({ van2_state: 'closed', capacity: capacityFor(n, big, 'closed', d.taken) }).eq('id', d.event.id)
    console.log(`[vans] ${auth.admin.email ?? auth.admin.userId} proposed ${body.targetEventId} to ${scope} of ${d.event.event_date}: ${r.sent?.length ?? 0} sent`)
    return NextResponse.json({ ok: true, ...r })
  } else if (body.action === 'resolve') {
    const resolution = String(body.resolution)
    if (!['refunded', 'moved', 'credited'].includes(resolution)) return NextResponse.json({ error: 'Unknown resolution.' }, { status: 400 })
    const r = await resolveOption(db, String(body.optionId ?? ''), { resolution: resolution as any, targetEventId: body.targetEventId ? String(body.targetEventId) : null, by: auth.admin.email ?? auth.admin.userId })
    return NextResponse.json(r.status === 200 ? { ok: true, awaitingPayment: (r as any).awaitingPayment, warning: (r as any).warning } : { error: r.error }, { status: r.status })
  } else {
    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  }
  const { error } = await db.from('event_dates').update(patch).eq('id', d.event.id)
  if (error) return NextResponse.json({ error: 'Could not save.' }, { status: 500 })
  console.log(`[vans] ${auth.admin.email ?? auth.admin.userId} ${d.event.event_date}: ${JSON.stringify(patch)}`)
  return NextResponse.json({ ok: true, ...patch })
}
