import type { SupabaseClient } from '@supabase/supabase-js'
import { bigVansFor, clampVans, splitVans, vanAdvice, vanSeats, vanStatus, type Party } from '@/lib/vans'

// Loads a night's parties (website + OTA) and works out the vans.
export async function loadVanNight(db: SupabaseClient, eventId: string) {
  const { data: ev, error } = await db.from('event_dates')
    .select('id, event_date, night_slug, night_name, product_id, capacity, van_count, big_vans, van2_state, is_open, operation_verdict, host_assigned, host_assigned_2, extra_hosts')
    .eq('id', eventId).maybeSingle()
  if (error) throw error
  if (!ev) return null
  const e = ev as any
  const [{ data: web, error: e1 }, { data: ota, error: e2 }] = await Promise.all([
    db.from('bookings').select('id, guest_name, quantity, created_at').eq('event_date', e.event_date).eq('night_slug', e.night_slug).eq('status', 'confirmed'),
    db.from('ota_bookings').select('id, guest_name, source, quantity, created_at, booking_status').eq('event_date', e.event_date).eq('night_slug', e.night_slug),
  ])
  if (e1 || e2) throw e1 ?? e2
  const names = new Map<string, { name: string; source: string }>()
  const parties: Party[] = [
    ...((web ?? []) as any[]).map((b) => { names.set(`bookings:${b.id}`, { name: b.guest_name || 'Guest', source: 'website' }); return { id: b.id, table: 'bookings' as const, quantity: b.quantity ?? 0, createdAt: b.created_at ?? '' } }),
    ...((ota ?? []) as any[]).filter((o) => !['refunded', 'didnt_happen_refund_owed'].includes(o.booking_status ?? ''))
      .map((o) => { names.set(`ota_bookings:${o.id}`, { name: o.guest_name || 'Guest', source: o.source }); return { id: o.id, table: 'ota_bookings' as const, quantity: o.quantity ?? 0, createdAt: o.created_at ?? '' } }),
  ]
  const vanCount = clampVans(e.van_count)   // every night runs vans; no setting yet = 1 van
  const bigVans = bigVansFor(vanCount, e.big_vans)
  const seats = vanSeats(vanCount, bigVans)
  const split = splitVans(parties, seats)
  const taken = parties.reduce((s, p) => s + p.quantity, 0)
  const status = vanStatus(split, seats, e.van2_state ?? 'open')
  const label = (p: Party) => ({ ...p, ...(names.get(`${p.table}:${p.id}`) ?? { name: 'Guest', source: '' }) })
  return {
    event: e,
    taken,
    vanCount,
    bigVans,
    split: { vans: split.vans.map((v) => v.map(label)), over: split.over.map(label) },
    status,
    advice: vanAdvice(status),
  }
}

type VanNight = NonNullable<Awaited<ReturnType<typeof loadVanNight>>>
/** Guests of the newest van (2 or more vans) plus anyone over capacity. */
export const newestVanParties = (d: VanNight) => whole(d, [...(d.vanCount >= 2 ? d.split.vans[d.vanCount - 1] : []), ...d.split.over])
/** Every guest on the night. */
export const allVanParties = (d: VanNight) => whole(d, [...d.split.vans.flat(), ...d.split.over])
// A group spread over vans appears once, with its full size.
function whole(d: VanNight, ps: VanNight['split']['over']) {
  const full = new Map([...d.split.vans.flat(), ...d.split.over].map((p) => [`${p.table}:${p.id}`, 0]))
  for (const p of [...d.split.vans.flat(), ...d.split.over]) full.set(`${p.table}:${p.id}`, (full.get(`${p.table}:${p.id}`) ?? 0) + p.quantity)
  const seen = new Set<string>()
  return ps.filter((p) => !seen.has(`${p.table}:${p.id}`) && !!seen.add(`${p.table}:${p.id}`)).map((p) => ({ ...p, quantity: full.get(`${p.table}:${p.id}`) ?? p.quantity }))
}
